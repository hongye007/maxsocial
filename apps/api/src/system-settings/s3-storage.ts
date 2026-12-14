import { createHash, createHmac } from 'node:crypto';
import type { PrismaService } from '../prisma.service.js';
import { decryptCreationKey } from './creation-channel-connection.js';

export type S3StorageConfig = {
  provider: 'r2' | 's3';
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  publicBaseUrl?: string;
};

function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function hmacSha256(key: string | Buffer, value: string): Buffer {
  return createHmac('sha256', key).update(value).digest();
}

function encodeS3Path(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');
}

function encodeQueryComponent(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * Generates an AWS SigV4 presigned URL (PUT or GET) for S3 / RainS3 / Cloudflare R2.
 * Uses `SignedHeaders=host` and `UNSIGNED-PAYLOAD` so browser direct PUT works without
 * header-signature mismatches across CORS preflights.
 */
export function createPresignedS3Url(
  config: Pick<S3StorageConfig, 'endpoint' | 'bucket' | 'accessKeyId' | 'secretAccessKey' | 'region'>,
  options: {
    method: 'GET' | 'PUT';
    key: string;
    expiresInSeconds?: number;
    now?: Date;
  }
): string {
  const valid = validateS3Config(config);
  const now = options.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = valid.region || 'auto';
  const expires = Math.max(60, Math.min(7 * 24 * 3600, Math.floor(options.expiresInSeconds ?? 900)));
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

  const normalizedKey = options.key.replace(/^\/+/, '');
  const canonicalUri = `/${valid.bucket}/${encodeS3Path(normalizedKey)}`;

  const queryParams: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${valid.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expires)],
    ['X-Amz-SignedHeaders', 'host']
  ];
  queryParams.sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeQueryComponent(k)}=${encodeQueryComponent(v)}`)
    .join('&');

  const canonicalHeaders = `host:${valid.endpoint.host}\n`;
  const canonicalRequest = [
    options.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${sha256Hex(canonicalRequest)}`;
  const signingKey = [region, 's3', 'aws4_request'].reduce(
    (acc, part) => hmacSha256(acc, part),
    hmacSha256(`AWS4${valid.secretAccessKey}`, dateStamp)
  );
  const signature = hmacSha256(signingKey, stringToSign).toString('hex');

  return `${valid.endpoint.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export function validateS3Config(input: {
  endpoint?: string;
  bucket?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  region?: string;
}): { endpoint: URL; bucket: string; accessKeyId: string; secretAccessKey: string; region: string } {
  if (!input.endpoint || !input.bucket || !input.accessKeyId || !input.secretAccessKey) {
    throw new Error('s3_config_invalid');
  }
  let endpoint: URL;
  try {
    endpoint = new URL(input.endpoint.trim());
  } catch {
    throw new Error('s3_config_invalid');
  }
  if (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') {
    throw new Error('s3_config_invalid');
  }
  const bucket = input.bucket.trim();
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('s3_config_invalid');
  }
  const accessKeyId = input.accessKeyId.trim();
  if (!accessKeyId || accessKeyId.length > 240) {
    throw new Error('s3_config_invalid');
  }
  const region = (input.region?.trim() || 'auto');
  return { endpoint, bucket, accessKeyId, secretAccessKey: input.secretAccessKey, region };
}

async function signedS3Fetch(
  config: Pick<S3StorageConfig, 'endpoint' | 'bucket' | 'accessKeyId' | 'secretAccessKey' | 'region'>,
  options: {
    method: 'GET' | 'PUT' | 'HEAD' | 'DELETE';
    key?: string;
    query?: Record<string, string>;
    body?: Buffer;
    contentType?: string;
    timeoutMs?: number;
  }
): Promise<Response> {
  const valid = validateS3Config(config);
  const time = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = time.slice(0, 8);
  const region = valid.region || 'auto';
  const signingScope = `${date}/${region}/s3/aws4_request`;
  const payloadHash = sha256Hex(options.body ?? '');

  const normalizedKey = options.key ? options.key.replace(/^\/+/, '') : '';
  const path = normalizedKey ? `/${valid.bucket}/${encodeS3Path(normalizedKey)}` : `/${valid.bucket}`;

  const queryEntries = Object.entries(options.query ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = queryEntries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const headerPairs: Array<[string, string]> = [
    ['host', valid.endpoint.host],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', time]
  ];
  if (options.contentType) {
    headerPairs.push(['content-type', options.contentType]);
  }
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
  const signingKey = [region, 's3', 'aws4_request'].reduce(
    (acc, part) => hmacSha256(acc, part),
    hmacSha256(`AWS4${valid.secretAccessKey}`, date)
  );
  const signature = hmacSha256(signingKey, stringToSign).toString('hex');

  const headers: Record<string, string> = {
    'x-amz-date': time,
    'x-amz-content-sha256': payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${valid.accessKeyId}/${signingScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  };
  if (options.contentType) {
    headers['content-type'] = options.contentType;
  }

  const url = `${valid.endpoint.origin}${path}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  return fetch(url, {
    method: options.method,
    headers,
    body: options.body ? new Uint8Array(options.body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeoutMs ?? 60_000)
  });
}

export async function testS3Bucket(config: Pick<S3StorageConfig, 'endpoint' | 'bucket' | 'accessKeyId' | 'secretAccessKey' | 'region'>): Promise<void> {
  const response = await signedS3Fetch(config, {
    method: 'GET',
    query: { 'list-type': '2', 'max-keys': '0' },
    timeoutMs: 10_000
  });
  await response.body?.cancel();
  if (!response.ok) {
    throw new Error(`s3_http_${response.status}`);
  }
}

export async function ensureS3Bucket(config: Pick<S3StorageConfig, 'endpoint' | 'bucket' | 'accessKeyId' | 'secretAccessKey' | 'region'>): Promise<void> {
  const headRes = await signedS3Fetch(config, {
    method: 'HEAD',
    timeoutMs: 10_000
  });
  await headRes.body?.cancel();
  if (headRes.ok) return;
  if (headRes.status !== 404) {
    throw new Error(`s3_head_bucket_http_${headRes.status}`);
  }
  const response = await signedS3Fetch(config, {
    method: 'PUT',
    timeoutMs: 15_000
  });
  await response.body?.cancel();
  if (!response.ok && response.status !== 409) {
    throw new Error(`s3_create_bucket_http_${response.status}`);
  }
}

export async function putS3Object(
  config: Pick<S3StorageConfig, 'endpoint' | 'bucket' | 'accessKeyId' | 'secretAccessKey' | 'region'>,
  key: string,
  body: Buffer,
  contentType = 'application/octet-stream'
): Promise<void> {
  const response = await signedS3Fetch(config, {
    method: 'PUT',
    key,
    body,
    contentType,
    timeoutMs: 120_000
  });
  await response.body?.cancel();
  if (!response.ok) {
    throw new Error(`s3_put_http_${response.status}`);
  }
}

export async function getS3Object(
  config: Pick<S3StorageConfig, 'endpoint' | 'bucket' | 'accessKeyId' | 'secretAccessKey' | 'region'>,
  key: string
): Promise<{ body: Buffer; contentType?: string }> {
  const response = await signedS3Fetch(config, {
    method: 'GET',
    key,
    timeoutMs: 120_000
  });
  if (response.status === 404) {
    await response.body?.cancel();
    throw new Error('s3_not_found');
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`s3_get_http_${response.status}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return {
    body: Buffer.from(arrayBuffer),
    contentType: response.headers.get('content-type') ?? undefined
  };
}

export async function headS3Object(
  config: Pick<S3StorageConfig, 'endpoint' | 'bucket' | 'accessKeyId' | 'secretAccessKey' | 'region'>,
  key: string
): Promise<{ exists: boolean; contentLength?: number }> {
  const response = await signedS3Fetch(config, {
    method: 'HEAD',
    key,
    timeoutMs: 15_000
  });
  await response.body?.cancel();
  if (response.status === 404) return { exists: false };
  if (!response.ok) throw new Error(`s3_head_http_${response.status}`);
  const len = Number(response.headers.get('content-length'));
  return { exists: true, contentLength: Number.isFinite(len) ? len : undefined };
}

export async function listS3Objects(
  config: Pick<S3StorageConfig, 'endpoint' | 'bucket' | 'accessKeyId' | 'secretAccessKey' | 'region'>,
  prefix: string,
  maxKeys = 100
): Promise<Array<{ key: string; size: number; lastModified?: string }>> {
  const response = await signedS3Fetch(config, {
    method: 'GET',
    query: { 'list-type': '2', prefix, 'max-keys': String(maxKeys) },
    timeoutMs: 20_000
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`s3_list_http_${response.status}`);
  }
  const xml = await response.text();
  const items: Array<{ key: string; size: number; lastModified?: string }> = [];
  const blockRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(xml)) !== null) {
    const block = match[1];
    const keyMatch = /<Key>([\s\S]*?)<\/Key>/.exec(block);
    const sizeMatch = /<Size>(\d+)<\/Size>/.exec(block);
    const modMatch = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block);
    if (keyMatch) {
      items.push({
        key: keyMatch[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'),
        size: sizeMatch ? Number(sizeMatch[1]) : 0,
        lastModified: modMatch?.[1]
      });
    }
  }
  return items;
}

export function envS3Config(): S3StorageConfig | null {
  const endpoint = process.env.MAXSOCIAL_S3_ENDPOINT?.trim();
  const bucket = process.env.MAXSOCIAL_S3_BUCKET?.trim();
  const accessKeyId = process.env.MAXSOCIAL_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.MAXSOCIAL_S3_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    provider: endpoint.includes('r2.cloudflarestorage.com') ? 'r2' : 's3',
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region: process.env.MAXSOCIAL_S3_REGION?.trim() || 'us-east-1',
    publicBaseUrl: process.env.MAXSOCIAL_S3_PUBLIC_BASE_URL?.trim() || undefined
  };
}

export async function resolveWorkspaceS3Config(
  prisma: PrismaService,
  workspaceId: string
): Promise<S3StorageConfig | null> {
  const row = await prisma.systemSetting.findUnique({
    where: { workspaceId_key: { workspaceId, key: 'storage.settings' } }
  });
  const value = row?.value as {
    defaultProvider?: string;
    providers?: Record<string, {
      endpoint?: string;
      bucket?: string;
      accessKeyId?: string;
      secretAccessKey?: string;
      region?: string;
      publicBaseUrl?: string;
    }>;
  } | null;

  const preferredOrder: Array<'r2' | 's3'> = value?.defaultProvider === 's3' ? ['s3', 'r2'] : ['r2', 's3'];
  for (const provider of preferredOrder) {
    const details = value?.providers?.[provider];
    if (details?.endpoint && details.bucket && details.accessKeyId && details.secretAccessKey) {
      try {
        const secretAccessKey = decryptCreationKey(details.secretAccessKey);
        return {
          provider,
          endpoint: details.endpoint,
          bucket: details.bucket,
          accessKeyId: details.accessKeyId,
          secretAccessKey,
          region: details.region?.trim() || (provider === 'r2' ? 'auto' : 'us-east-1'),
          publicBaseUrl: details.publicBaseUrl?.trim() || undefined
        };
      } catch {
        // Ignore undecryptable legacy secret and try next
      }
    }
  }
  return envS3Config();
}
