import { createHash, createHmac } from 'node:crypto';

const scope = 'https://www.googleapis.com/auth/drive.file';

export function driveOAuthConfig() {
  const client_id = process.env.MAXSOCIAL_DRIVE_CLIENT_ID?.trim();
  const client_secret = process.env.MAXSOCIAL_DRIVE_CLIENT_SECRET?.trim();
  const redirect_uri = process.env.MAXSOCIAL_DRIVE_REDIRECT_URI?.trim();
  if (!client_id || !client_secret || !redirect_uri) return undefined;
  try {
    const url = new URL(redirect_uri);
    if (!(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) ||
        url.pathname !== '/storage-settings/drive/callback' || url.username || url.password || url.search || url.hash) return undefined;
  } catch { return undefined; }
  return { client_id, client_secret, redirect_uri };
}

export function driveAuthorizationUrl(config: NonNullable<ReturnType<typeof driveOAuthConfig>>, state: string, verifier: string) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({ client_id: config.client_id, redirect_uri: config.redirect_uri, scope, state,
    response_type: 'code', access_type: 'offline', prompt: 'consent',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }).toString();
  return url.toString();
}

export async function driveToken(fields: Record<string, string>) {
  const config = driveOAuthConfig();
  if (!config) throw new Error('drive_not_configured');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ client_id: config.client_id, client_secret: config.client_secret, ...fields }),
    redirect: 'error', signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error(response.status === 400 || response.status === 401 ? 'drive_reconnect' : 'drive_unavailable');
  const token = await response.json() as { access_token?: string; refresh_token?: string; scope?: string };
  if (!token.access_token || (token.scope && !token.scope.split(' ').includes(scope))) throw new Error('drive_scope_missing');
  return token;
}

export async function driveRequest<T>(accessToken: string, path: string, body?: Record<string, unknown>): Promise<T> {
  const response = await fetch('https://www.googleapis.com/drive/v3/' + path, {
    headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    redirect: 'error', signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error(`drive_http_${response.status}`);
  return response.json() as Promise<T>;
}

export async function testR2Bucket(input: { endpoint: string; bucket: string; accessKeyId: string; secret: string }) {
  const endpoint = new URL(input.endpoint);
  if (!/^https:\/\/[a-f0-9]{32}(?:\.(?:eu|us|fedramp))?\.r2\.cloudflarestorage\.com\/?$/.test(input.endpoint) ||
      !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(input.bucket) || !/^[a-zA-Z0-9]+$/.test(input.accessKeyId)) {
    throw new Error('r2_config_invalid');
  }
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const sign = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();
  const time = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = time.slice(0, 8);
  const signingScope = `${date}/auto/s3/aws4_request`;
  const digest = hash('');
  const names = 'host;x-amz-content-sha256;x-amz-date';
  const query = 'list-type=2&max-keys=0';
  const path = `/${input.bucket}`;
  const canonical = ['GET', path, query, `host:${endpoint.host}\nx-amz-content-sha256:${digest}\nx-amz-date:${time}\n`, names, digest].join('\n');
  const signingKey = ['auto', 's3', 'aws4_request'].reduce((key, part) => sign(key, part), sign(`AWS4${input.secret}`, date));
  const signature = sign(signingKey, `AWS4-HMAC-SHA256\n${time}\n${signingScope}\n${hash(canonical)}`).toString('hex');
  const response = await fetch(`${endpoint.origin}${path}?${query}`, {
    headers: { 'x-amz-date': time, 'x-amz-content-sha256': digest,
      Authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${signingScope}, SignedHeaders=${names}, Signature=${signature}` },
    redirect: 'error', signal: AbortSignal.timeout(10000)
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error(`r2_http_${response.status}`);
}
