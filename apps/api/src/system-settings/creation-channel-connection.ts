import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { request, type RequestOptions } from 'node:https';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { HttpsProxyAgent } from 'https-proxy-agent';

const runFile = promisify(execFile);

// Use deployment configuration first, then the local Mac's HTTPS proxy.
// Proxy configuration is server-owned and is never accepted from a channel form.
export async function outboundProxy() {
  const configured = process.env.MAXSOCIAL_OUTBOUND_PROXY ?? process.env.HTTPS_PROXY ?? process.env.https_proxy;
  if (configured !== undefined) return configured || undefined;
  if (process.platform !== 'darwin') return undefined;
  try {
    const { stdout } = await runFile('/usr/sbin/scutil', ['--proxy'], { timeout: 1000 });
    if (!/^\s*HTTPSEnable\s*:\s*1\s*$/m.test(stdout)) return undefined;
    const host = stdout.match(/^\s*HTTPSProxy\s*:\s*(\S+)\s*$/m)?.[1];
    const port = stdout.match(/^\s*HTTPSPort\s*:\s*(\d+)\s*$/m)?.[1];
    return host && port ? `http://${host}:${port}` : undefined;
  } catch { return undefined; }
}

// A deployment can supply a shared key; local installations retain an owner-only key
// outside the database and version control. Back it up alongside the database.
function encryptionKey() {
  const configured = process.env.MAXSOCIAL_CREDENTIAL_ENCRYPTION_KEY;
  if (configured) {
    const key = Buffer.from(configured, 'base64');
    if (key.length !== 32) throw new Error('Credential encryption key must contain 32 bytes.');
    return key;
  }
  const directory = resolve(process.cwd(), '.cache', 'credentials');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = resolve(directory, 'master.key');
  try { writeFileSync(path, randomBytes(32), { mode: 0o600, flag: 'wx' }); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const key = readFileSync(path);
  if (key.length !== 32) throw new Error('Invalid credential encryption key.');
  return key;
}

export function encryptCreationKey(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(part => part.toString('base64')).join('.');
}

export function decryptCreationKey(value: string) {
  const [iv, tag, data] = value.split('.').map(part => Buffer.from(part, 'base64'));
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data), cipher.final()]).toString('utf8');
}

const blockedV4 = new BlockList();
const blockedV6 = new BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['192.0.0.0', 24], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blockedV4.addSubnet(address, prefix, 'ipv4');
blockedV6.addSubnet('::', 128, 'ipv6');
blockedV6.addSubnet('::1', 128, 'ipv6');
blockedV6.addSubnet('::ffff:0:0', 96, 'ipv6');
blockedV6.addSubnet('fc00::', 7, 'ipv6');
blockedV6.addSubnet('fe80::', 10, 'ipv6');
blockedV6.addSubnet('ff00::', 8, 'ipv6');

const elevenLabsOrigin = 'https://api.elevenlabs.io';
export const atomflowImageApiBase = 'https://api.atomflow.vip/v1';
const geminiOrigin = 'https://generativelanguage.googleapis.com';
const geminiApiBase = `${geminiOrigin}/v1beta`;
const fixedImageModelBases = new Map([
  ['https://api.openai.com', 'https://api.openai.com/v1'],
  ['https://api.openai.com/v1', 'https://api.openai.com/v1'],
  [geminiOrigin, geminiApiBase],
  [geminiApiBase, geminiApiBase],
  [`${geminiApiBase}/openai`, `${geminiApiBase}/openai`],
  ['https://api.minimax.io', 'https://api.minimax.io/v1'],
  ['https://api.minimax.io/v1', 'https://api.minimax.io/v1'],
  ['https://api.minimax.cn', 'https://api.minimax.cn/v1'],
  ['https://api.minimax.cn/v1', 'https://api.minimax.cn/v1'],
  ['https://api.minimaxi.com', 'https://api.minimaxi.com/v1'],
  ['https://api.minimaxi.com/v1', 'https://api.minimaxi.com/v1'],
  [atomflowImageApiBase, atomflowImageApiBase]
]);

export function isElevenLabsModelEndpoint(baseUrl: string) {
  const address = baseUrl.trim().replace(/\/$/, '');
  return address === elevenLabsOrigin || address === `${elevenLabsOrigin}/v1`;
}

export function isAtomflowImageEndpoint(baseUrl: string) {
  return baseUrl.trim().replace(/\/$/, '') === atomflowImageApiBase;
}

export function elevenLabsErrorReason(body: string, status: number) {
  try {
    const detail = JSON.parse(body)?.detail;
    for (const code of [detail?.status, detail?.code]) {
      if (code === 'invalid_api_key' || code === 'missing_permissions' || code === 'workspace_not_found') return `elevenlabs_${code}`;
    }
  } catch { /* Fall back to the HTTP status. */ }
  return `http_${status}`;
}

export async function listCreationModels(baseUrl: string, apiKey: string) {
  const address = baseUrl.trim().replace(/\/$/, '');
  const elevenLabs = isElevenLabsModelEndpoint(baseUrl);
  const fixedBase = elevenLabs ? `${elevenLabsOrigin}/v1` : fixedImageModelBases.get(address);
  const geminiNative = fixedBase === geminiApiBase;
  const gemini = geminiNative || fixedBase === `${geminiApiBase}/openai`;
  const url = new URL(`${fixedBase ?? address}/models`);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.port && url.port !== '443')) throw new Error('invalid_url');
  if (geminiNative) url.searchParams.set('pageSize', '1000');
  const proxy = await outboundProxy();
  const destination: Pick<RequestOptions, 'family' | 'lookup'> = {};
  // Built-in origins use the same DNS and TLS behavior as their production endpoints.
  // Pin validated DNS answers for user-configurable providers. Do not follow redirects.
  if (!fixedBase) {
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await lookup(hostname, { all: true });
    const fakeDns = new BlockList();
    fakeDns.addSubnet('198.18.0.0', 15, 'ipv4');
    if (!addresses.length || addresses.some(item => (item.family === 6 ? blockedV6.check(item.address, 'ipv6') : blockedV4.check(item.address, 'ipv4')) && !(proxy && !isIP(hostname) && item.family === 4 && fakeDns.check(item.address, 'ipv4')))) throw new Error('invalid_url');
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) throw new Error('invalid_url');
    const address = addresses[0];
    destination.family = address.family;
    destination.lookup = (_host, _options, callback) => callback(null, address.address, address.family);
  }
  const credentials = elevenLabs ? { 'xi-api-key': apiKey } : geminiNative ? { 'x-goog-api-key': apiKey } : { Authorization: `Bearer ${apiKey}` };
  const timeout = fixedBase ? 6000 : 10000;
  function requestModels() {
    const agent = proxy ? new HttpsProxyAgent(proxy) : undefined;
    return new Promise<string[]>((accept, reject) => {
      const req = request(url, {
        agent,
        headers: { ...credentials, Accept: 'application/json' },
        ...destination,
        timeout
      }, response => {
        const status = response.statusCode ?? 502;
        if (status !== 200 && !elevenLabs && !gemini) { response.resume(); reject(new Error(`http_${status}`)); return; }
        let data = '';
        response.on('data', chunk => { data += String(chunk); if (data.length > 1024 * 1024) req.destroy(new Error('invalid_response')); });
        response.on('error', () => reject(new Error('connection_failed')));
        response.on('end', () => {
          if (status !== 200) {
            const reason = elevenLabs ? elevenLabsErrorReason(data, status)
              : status === 400 && /API_KEY_INVALID|(?:pass a valid|API key not valid)/i.test(data) ? 'gemini_invalid_api_key' : `http_${status}`;
            reject(new Error(reason));
            return;
          }
          try {
            const body = JSON.parse(data);
            const entries: unknown = elevenLabs ? body : geminiNative ? body?.models : body?.data;
            if (!Array.isArray(entries)) throw new Error('invalid_response');
            const models = [...new Set(entries.flatMap((item: { id?: unknown; model_id?: unknown; name?: unknown; can_do_text_to_speech?: boolean } | null) => {
              const id = elevenLabs ? item?.model_id : geminiNative && typeof item?.name === 'string' ? item.name.replace(/^models\//, '') : item?.id;
              return typeof id === 'string' && id.length <= 160 && (!elevenLabs || item?.can_do_text_to_speech === true) ? [id] : [];
            }))].sort();
            accept(models);
          } catch (error) { reject(error instanceof Error && error.message === 'model_missing' ? error : new Error('invalid_response')); }
        });
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', error => reject(new Error(error.message === 'invalid_response' ? 'invalid_response' : 'connection_failed')));
      const deadline = setTimeout(() => req.destroy(new Error('timeout')), timeout);
      req.on('close', () => { clearTimeout(deadline); agent?.destroy(); });
      req.end();
    });
  }
  try { return await requestModels(); }
  catch (error) {
    if (!fixedBase || !(error instanceof Error) || error.message !== 'connection_failed') throw error;
    return requestModels();
  }
}

export async function testCreationConnection(baseUrl: string, apiKey: string, model: string) {
  const models = await listCreationModels(baseUrl, apiKey);
  if (!models.includes(model)) throw new Error('model_missing');
}

export async function fetchPixabay(url: string): Promise<Response> {
  const target = new URL(url);
  if (target.origin !== 'https://pixabay.com' || target.username || target.password ||
      !['/api/', '/api/videos/'].includes(target.pathname)) throw new Error('invalid_url');
  const proxy = await outboundProxy();
  function query() {
    const signal = AbortSignal.timeout(6000);
    if (!proxy) return fetch(target.href, { redirect: 'error', signal });
    const agent = new HttpsProxyAgent(proxy);
    return new Promise<Response>((accept, reject) => {
      const req = request(target, { agent, signal }, response => {
        const status = response.statusCode ?? 502;
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 1024 * 1024) req.destroy(new Error('invalid_response'));
          else chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('end', () => accept(new Response(Buffer.concat(chunks).toString('utf8') || null, { status })));
      });
      req.on('error', reject);
      req.on('close', () => agent.destroy());
      req.end();
    });
  }
  try { return await query(); }
  catch (error) {
    if (error instanceof Error && error.message === 'invalid_response') throw error;
    return query();
  }
}

export async function stockResponseError(providerId: string, response: Response) {
  if (providerId === 'pixabay' && response.status === 400) {
    const body = await response.text();
    if (/invalid or missing api key/i.test(body)) return 'pixabay_invalid_api_key';
  } else {
    await response.body?.cancel();
  }
  return `http_${response.status}`;
}
