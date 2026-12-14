#!/usr/bin/env node
import { createHash, createHmac } from 'node:crypto';
import { copyFileSync, existsSync, openSync, readFileSync, readSync, statSync, closeSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const PART_SIZE = 10 * 1024 * 1024; // 10 MiB multipart chunks
const MULTIPART_THRESHOLD = 16 * 1024 * 1024; // 16 MiB

function loadDotEnv(filePath) {
  if (!existsSync(filePath)) return;
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv(join(ROOT, '.env'));

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

function hmacSha256(key, value) {
  return createHmac('sha256', key).update(value).digest();
}

function encodeS3Path(key) {
  return key
    .split('/')
    .map((segment) =>
      encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    )
    .join('/');
}

function encodeQueryComponent(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function getConfig() {
  const endpoint = (process.env.RELEASE_S3_ENDPOINT || '').trim();
  const bucket = (process.env.RELEASE_S3_BUCKET || '').trim();
  const accessKeyId = (process.env.RELEASE_S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.RELEASE_S3_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.RELEASE_S3_REGION || 'auto').trim();
  const prefix = (process.env.RELEASE_S3_PREFIX || 'downloads').replace(/^\/+|\/+$/g, '');
  const publicBaseUrl = (process.env.RELEASE_S3_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      'Missing S3 config. Required env vars: RELEASE_S3_ENDPOINT, RELEASE_S3_BUCKET, RELEASE_S3_ACCESS_KEY_ID, RELEASE_S3_SECRET_ACCESS_KEY'
    );
  }
  return {
    endpoint: new URL(endpoint),
    bucket,
    accessKeyId,
    secretAccessKey,
    region,
    prefix,
    publicBaseUrl: publicBaseUrl || `${new URL(endpoint).origin}/${bucket}`
  };
}

async function signedS3Fetch(config, options) {
  const time = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = time.slice(0, 8);
  const signingScope = `${date}/${config.region}/s3/aws4_request`;
  const bodyBuf = options.body ? (Buffer.isBuffer(options.body) ? options.body : Buffer.from(options.body)) : Buffer.alloc(0);
  const payloadHash = sha256Hex(bodyBuf);

  const normalizedKey = options.key ? options.key.replace(/^\/+/, '') : '';
  const path = normalizedKey ? `/${config.bucket}/${encodeS3Path(normalizedKey)}` : `/${config.bucket}`;

  const queryEntries = Object.entries(options.query || {}).sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = queryEntries
    .map(([k, v]) => `${encodeQueryComponent(k)}=${encodeQueryComponent(v)}`)
    .join('&');

  const headerPairs = [
    ['host', config.endpoint.host],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', time]
  ];
  if (options.contentType) headerPairs.push(['content-type', options.contentType]);
  if (options.cacheControl) headerPairs.push(['cache-control', options.cacheControl]);
  if (options.contentDisposition) headerPairs.push(['content-disposition', options.contentDisposition]);
  headerPairs.sort(([a], [b]) => a.localeCompare(b));

  const signedHeaders = headerPairs.map(([k]) => k).join(';');
  const canonicalHeaders = headerPairs.map(([k, v]) => `${k}:${v}\n`).join('');
  const canonicalRequest = [
    options.method,
    path,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n');

  const stringToSign = `AWS4-HMAC-SHA256\n${time}\n${signingScope}\n${sha256Hex(canonicalRequest)}`;
  const signingKey = [config.region, 's3', 'aws4_request'].reduce(
    (acc, part) => hmacSha256(acc, part),
    hmacSha256(`AWS4${config.secretAccessKey}`, date)
  );
  const signature = hmacSha256(signingKey, stringToSign).toString('hex');

  const headers = {
    'x-amz-date': time,
    'x-amz-content-sha256': payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${signingScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  };
  if (options.contentType) headers['content-type'] = options.contentType;
  if (options.cacheControl) headers['cache-control'] = options.cacheControl;
  if (options.contentDisposition) headers['content-disposition'] = options.contentDisposition;

  const url = `${config.endpoint.origin}${path}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  return fetch(url, {
    method: options.method,
    headers,
    body: bodyBuf.length > 0 ? new Uint8Array(bodyBuf) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeoutMs ?? 120_000)
  });
}

async function putObjectSimple(config, key, body, opts = {}) {
  const res = await signedS3Fetch(config, {
    method: 'PUT',
    key,
    body,
    contentType: opts.contentType || 'application/octet-stream',
    cacheControl: opts.cacheControl,
    contentDisposition: opts.contentDisposition,
    timeoutMs: 120_000
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`PUT ${key} failed (${res.status}): ${text.slice(0, 300)}`);
  }
  await res.body?.cancel();
}

async function uploadMultipart(config, key, filePath, opts = {}) {
  const size = statSync(filePath).size;
  const totalParts = Math.ceil(size / PART_SIZE);

  const initRes = await signedS3Fetch(config, {
    method: 'POST',
    key,
    query: { uploads: '' },
    contentType: opts.contentType || 'application/octet-stream',
    cacheControl: opts.cacheControl,
    contentDisposition: opts.contentDisposition,
    timeoutMs: 30_000
  });
  const initXml = await initRes.text();
  if (!initRes.ok) {
    throw new Error(`InitiateMultipartUpload ${key} failed (${initRes.status}): ${initXml.slice(0, 300)}`);
  }
  const uploadIdMatch = initXml.match(/<UploadId>([^<]+)<\/UploadId>/);
  if (!uploadIdMatch) {
    throw new Error(`Could not parse UploadId from response: ${initXml.slice(0, 300)}`);
  }
  const uploadId = uploadIdMatch[1];

  const fd = openSync(filePath, 'r');
  const completedParts = [];
  try {
    for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
      const offset = (partNumber - 1) * PART_SIZE;
      const chunkLen = Math.min(PART_SIZE, size - offset);
      const buf = Buffer.allocUnsafe(chunkLen);
      let bytesRead = 0;
      while (bytesRead < chunkLen) {
        const n = readSync(fd, buf, bytesRead, chunkLen - bytesRead, offset + bytesRead);
        if (n <= 0) break;
        bytesRead += n;
      }
      const chunk = bytesRead === chunkLen ? buf : buf.subarray(0, bytesRead);

      let etag = '';
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const partRes = await signedS3Fetch(config, {
            method: 'PUT',
            key,
            query: { partNumber: String(partNumber), uploadId },
            body: chunk,
            timeoutMs: 180_000
          });
          if (!partRes.ok) {
            const errText = await partRes.text().catch(() => '');
            throw new Error(`UploadPart ${partNumber}/${totalParts} failed (${partRes.status}): ${errText.slice(0, 200)}`);
          }
          etag = partRes.headers.get('etag') || '';
          await partRes.body?.cancel();
          break;
        } catch (err) {
          if (attempt === 3) throw err;
          console.warn(`  retrying part ${partNumber}/${totalParts} (attempt ${attempt + 1})...`);
          await new Promise((r) => setTimeout(r, 1000 * attempt));
        }
      }
      completedParts.push({ partNumber, etag });
      const pct = Math.round((partNumber / totalParts) * 100);
      process.stdout.write(`\r  uploading ${basename(filePath)}: ${partNumber}/${totalParts} parts (${pct}%)`);
    }
    process.stdout.write('\n');

    const completeXml =
      '<CompleteMultipartUpload>' +
      completedParts
        .map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${p.etag}</ETag></Part>`)
        .join('') +
      '</CompleteMultipartUpload>';

    const completeRes = await signedS3Fetch(config, {
      method: 'POST',
      key,
      query: { uploadId },
      body: Buffer.from(completeXml, 'utf8'),
      contentType: 'application/xml',
      timeoutMs: 60_000
    });
    if (!completeRes.ok) {
      const errText = await completeRes.text().catch(() => '');
      throw new Error(`CompleteMultipartUpload ${key} failed (${completeRes.status}): ${errText.slice(0, 300)}`);
    }
    await completeRes.body?.cancel();
  } catch (err) {
    await signedS3Fetch(config, {
      method: 'DELETE',
      key,
      query: { uploadId },
      timeoutMs: 15_000
    }).catch(() => {});
    throw err;
  } finally {
    closeSync(fd);
  }
}

async function uploadFile(config, filePath, key, opts = {}) {
  const size = statSync(filePath).size;
  const mb = (size / (1024 * 1024)).toFixed(2);
  console.log(`Uploading ${basename(filePath)} (${mb} MB) -> s3://${config.bucket}/${key}`);
  if (size >= MULTIPART_THRESHOLD) {
    await uploadMultipart(config, key, filePath, opts);
  } else {
    const body = readFileSync(filePath);
    await putObjectSimple(config, key, body, opts);
  }
  const publicUrl = `${config.publicBaseUrl}/${key}`;
  const headRes = await fetch(publicUrl, { method: 'HEAD', signal: AbortSignal.timeout(15_000) });
  await headRes.body?.cancel();
  if (!headRes.ok) {
    console.warn(`  WARNING: Public HEAD ${publicUrl} returned HTTP ${headRes.status} (check bucket public-read policy)`);
  } else {
    const len = headRes.headers.get('content-length') || '?';
    console.log(`  Verified public download: ${publicUrl} (HTTP ${headRes.status}, ${len} bytes)`);
  }
  return publicUrl;
}

async function runTest(config) {
  const probeKey = `${config.prefix ? `${config.prefix}/` : ''}.upload-probe-${Date.now()}.txt`;
  const payload = `maxsocial-s3-probe ${new Date().toISOString()}\n`;
  console.log(`1. Testing authenticated PUT -> s3://${config.bucket}/${probeKey}`);
  await putObjectSimple(config, probeKey, Buffer.from(payload, 'utf8'), {
    contentType: 'text/plain; charset=utf-8',
    cacheControl: 'no-store'
  });
  console.log('   PUT succeeded.');

  const publicUrl = `${config.publicBaseUrl}/${probeKey}`;
  console.log(`2. Testing public GET -> ${publicUrl}`);
  const getRes = await fetch(publicUrl, { method: 'GET', signal: AbortSignal.timeout(15_000) });
  const fetched = await getRes.text();
  if (!getRes.ok) {
    console.warn(`   Public GET returned HTTP ${getRes.status} (bucket may be private; check RainS3 public-read settings).`);
  } else if (fetched !== payload) {
    throw new Error(`Public GET content mismatch for ${publicUrl}`);
  } else {
    console.log(`   Public GET succeeded (HTTP ${getRes.status}, content verified).`);
  }

  console.log(`3. Cleaning up probe object -> DELETE s3://${config.bucket}/${probeKey}`);
  const delRes = await signedS3Fetch(config, { method: 'DELETE', key: probeKey, timeoutMs: 15_000 });
  if (!delRes.ok) {
    const errText = await delRes.text().catch(() => '');
    throw new Error(`DELETE probe failed (${delRes.status}): ${errText.slice(0, 200)}`);
  }
  await delRes.body?.cancel();
  console.log('   Probe deleted cleanly. RainS3 connectivity test PASSED.');
}

async function main() {
  const args = process.argv.slice(2);
  const config = getConfig();

  if (args.includes('--test')) {
    await runTest(config);
    return;
  }

  const versionFlagIdx = args.indexOf('--version');
  const desktopPkg = JSON.parse(readFileSync(join(ROOT, 'apps', 'desktop', 'package.json'), 'utf8'));
  const version = versionFlagIdx >= 0 && args[versionFlagIdx + 1] ? args[versionFlagIdx + 1] : String(desktopPkg.version).trim();
  const prefix = config.prefix ? `${config.prefix}/` : '';

  const releaseDir = join(ROOT, 'apps', 'desktop', 'release');
  const tmpCliPath = join(ROOT, 'tmp', `maxsocial-cli-${version}.tar.gz`);
  const releaseCliPath = join(releaseDir, `maxsocial-cli-${version}.tar.gz`);
  if (!existsSync(releaseCliPath) && existsSync(tmpCliPath)) {
    copyFileSync(tmpCliPath, releaseCliPath);
  }

  // Generate standard electron-updater latest-mac.yml from the built .zip + .zip.blockmap files
  const macEntries = [];
  for (const arch of ['arm64', 'x64']) {
    const zipName = `MaxSocial-${version}-${arch}.zip`;
    const zipPath = join(releaseDir, zipName);
    if (!existsSync(zipPath)) continue;
    const zipBytes = readFileSync(zipPath);
    const sha512 = createHash('sha512').update(zipBytes).digest('base64');
    const blockMapPath = `${zipPath}.blockmap`;
    const blockMapSize = existsSync(blockMapPath) ? statSync(blockMapPath).size : undefined;
    macEntries.push({ url: zipName, sha512, size: zipBytes.length, blockMapSize });
  }
  if (macEntries.length > 0) {
    const primary = macEntries[0];
    const ymlLines = [
      `version: ${version}`,
      'files:',
      ...macEntries.flatMap((entry) => [
        `  - url: ${entry.url}`,
        `    sha512: ${entry.sha512}`,
        `    size: ${entry.size}`,
        ...(entry.blockMapSize ? [`    blockMapSize: ${entry.blockMapSize}`] : [])
      ]),
      `path: ${primary.url}`,
      `sha512: ${primary.sha512}`,
      `releaseDate: '${new Date().toISOString()}'`,
      ''
    ];
    writeFileSync(join(releaseDir, 'latest-mac.yml'), ymlLines.join('\n'), 'utf8');
  }

  const artifacts = [
    {
      path: join(releaseDir, `MaxSocial-${version}-arm64.dmg`),
      key: `${prefix}MaxSocial-${version}-arm64.dmg`,
      contentType: 'application/x-apple-diskimage',
      cacheControl: 'public, max-age=31536000, immutable'
    },
    {
      path: join(releaseDir, `MaxSocial-${version}-arm64.dmg`),
      key: `${prefix}MaxSocial-latest-arm64.dmg`,
      contentType: 'application/x-apple-diskimage',
      cacheControl: 'no-cache, max-age=60'
    },
    {
      path: join(releaseDir, `MaxSocial-${version}-arm64.zip`),
      key: `${prefix}MaxSocial-${version}-arm64.zip`,
      contentType: 'application/zip',
      cacheControl: 'public, max-age=31536000, immutable'
    },
    {
      path: join(releaseDir, `maxsocial-cli-${version}.tar.gz`),
      key: `${prefix}maxsocial-cli-${version}.tar.gz`,
      contentType: 'application/gzip',
      cacheControl: 'public, max-age=31536000, immutable'
    },
    {
      path: join(releaseDir, `maxsocial-cli-${version}.tar.gz`),
      key: `${prefix}maxsocial-cli.tar.gz`,
      contentType: 'application/gzip',
      cacheControl: 'public, max-age=300'
    }
  ];

  const optionalArtifacts = [
    {
      path: join(releaseDir, `MaxSocial-${version}-arm64.zip.blockmap`),
      key: `${prefix}MaxSocial-${version}-arm64.zip.blockmap`,
      contentType: 'application/octet-stream',
      cacheControl: 'public, max-age=31536000, immutable',
      attachment: true
    },
    {
      path: join(releaseDir, `MaxSocial-${version}-x64.dmg`),
      key: `${prefix}MaxSocial-${version}-x64.dmg`,
      contentType: 'application/x-apple-diskimage',
      cacheControl: 'public, max-age=31536000, immutable',
      attachment: true
    },
    {
      path: join(releaseDir, `MaxSocial-${version}-x64.zip`),
      key: `${prefix}MaxSocial-${version}-x64.zip`,
      contentType: 'application/zip',
      cacheControl: 'public, max-age=31536000, immutable',
      attachment: true
    },
    {
      path: join(releaseDir, `MaxSocial-${version}-x64.zip.blockmap`),
      key: `${prefix}MaxSocial-${version}-x64.zip.blockmap`,
      contentType: 'application/octet-stream',
      cacheControl: 'public, max-age=31536000, immutable',
      attachment: true
    },
    // Upload latest-mac.yml LAST so auto-updaters never see a manifest before binaries finish uploading
    {
      path: join(releaseDir, 'latest-mac.yml'),
      key: `${prefix}latest-mac.yml`,
      contentType: 'text/yaml; charset=utf-8',
      cacheControl: 'no-cache, no-store, must-revalidate',
      attachment: false
    }
  ].filter((item) => existsSync(item.path));

  const missing = artifacts.filter((a) => !existsSync(a.path));
  if (missing.length > 0) {
    throw new Error(`Missing release artifacts for v${version}:\n${missing.map((m) => `  - ${m.path}`).join('\n')}`);
  }

  const uploadedUrls = [];
  for (const item of [...artifacts.map((a) => ({ ...a, attachment: true })), ...optionalArtifacts]) {
    const url = await uploadFile(config, item.path, item.key, {
      contentType: item.contentType,
      cacheControl: item.cacheControl,
      ...(item.attachment ? { contentDisposition: `attachment; filename="${basename(item.key)}"` } : {})
    });
    uploadedUrls.push(url);
  }

  console.log('\nRelease upload complete:');
  for (const url of uploadedUrls) {
    console.log(`  - ${url}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
