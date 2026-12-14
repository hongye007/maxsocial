import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import { request } from 'node:https';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { atomflowImageApiBase, decryptCreationKey, isAtomflowImageEndpoint, outboundProxy } from '../system-settings/creation-channel-connection.js';
import type { ChannelConfig, RouteConfig } from '../system-settings/creation-channel-status.js';

export type MaterialImageAspectRatio = '4:5' | '9:16' | '16:9' | '1:1';

function imageSizeForAspectRatio(aspectRatio?: MaterialImageAspectRatio): string {
  if (aspectRatio === '16:9') return '1536x1024';
  if (aspectRatio === '4:5' || aspectRatio === '9:16') return '1024x1536';
  return '1024x1024';
}

export async function generateAtomflowMaterial(
  db: Pick<Prisma.TransactionClient, 'systemSetting'>,
  workspaceId: string,
  prompt: string,
  aspectRatio?: MaterialImageAspectRatio,
  referenceImage?: { bytes: Buffer; contentType: string }
) {
  const prefix = 'creation_channel.image.';
  const rows = await db.systemSetting.findMany({ where: { workspaceId, key: { in: [prefix+'default',prefix+'openai',prefix+'atomflow'] } } });
  const route = rows.find(row=>row.key===prefix+'default')?.value as RouteConfig | undefined;
  const fallbackProvider = !route
    ? (rows.some(row=>row.key===prefix+'openai') ? 'openai' : rows.some(row=>row.key===prefix+'atomflow') ? 'atomflow' : undefined)
    : undefined;
  const provider = route?.primaryProviderId ?? route?.providerId ?? fallbackProvider;
  const config = rows.find(row=>row.key===prefix+provider)?.value as ChannelConfig | undefined;
  if (!['atomflow','openai'].includes(provider ?? '') || !config?.url || !isAtomflowImageEndpoint(config.url) ||
      !config.encryptedKey || (route?.enabledProviderIds && !route.enabledProviderIds.includes(provider!))) {
    throw new BadRequestException('请在工作区启用并配置 Atomflow 图片服务。');
  }
  let key: string;
  try { key = decryptCreationKey(config.encryptedKey); }
  catch { throw new ServiceUnavailableException('当前服务无法解开工作区的 Atomflow 凭据。请检查凭据加密配置。'); }
  const proxy = await outboundProxy();
  const preferredSize = imageSizeForAspectRatio(aspectRatio);

  if (referenceImage?.bytes?.length) {
    const baseUrl = config.url.trim().replace(/\/+$/, '');
    const candidateModels = [...new Set([config.model?.trim(), 'gpt-image-2', 'gpt-image-1'].filter((m): m is string => Boolean(m)))];
    let lastStatus = 503;
    let lastDetail = '';
    for (const model of candidateModels) {
      const form = new FormData();
      form.append('model', model);
      form.append('prompt', prompt);
      form.append('size', preferredSize);
      form.append('response_format', 'b64_json');
      form.append(
        'image[]',
        new Blob([new Uint8Array(referenceImage.bytes)], { type: referenceImage.contentType || 'image/jpeg' }),
        'reference_portrait.jpg'
      );
      const res = await fetch(`${baseUrl}/images/edits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal: AbortSignal.timeout(160_000)
      });
      if (!res.ok) {
        lastStatus = res.status;
        lastDetail = (await res.text().catch(() => '')).slice(0, 180);
        if ([404, 429, 503].includes(res.status) && model !== candidateModels[candidateModels.length - 1]) {
          continue;
        }
        throw new ServiceUnavailableException(`人物海报生图失败（HTTP ${res.status}）：${lastDetail || '请稍后重试'}`);
      }
      const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
      const b64 = data.data?.[0]?.b64_json;
      if (typeof b64 === 'string' && b64.length > 0) {
        return Buffer.from(b64, 'base64');
      }
      const imageUrl = data.data?.[0]?.url;
      if (typeof imageUrl === 'string' && imageUrl.startsWith('http')) {
        const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(30_000) });
        if (imgRes.ok) return Buffer.from(await imgRes.arrayBuffer());
      }
    }
    throw new ServiceUnavailableException(`人物海报生图失败（HTTP ${lastStatus}）：${lastDetail || '未返回有效图片，请稍后重试。'}`);
  }

  const requestImage = (size: string) => {
    const payload = JSON.stringify({ model: config.model || 'gpt-image-2', prompt, size, quality:'high', n:1, response_format:'b64_json' });
    return new Promise<{ status: number; bytes?: Buffer }>((resolve,reject)=>{
      const req = request(`${atomflowImageApiBase}/images/generations`, {
        method:'POST', signal:AbortSignal.timeout(150000), agent:proxy ? new HttpsProxyAgent(proxy) : undefined,
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}
      }, response=>{
        let length=0;
        const chunks:Buffer[]=[];
        response.on('error',reject);
        response.on('data',(chunk:Buffer)=>{
          length+=chunk.length;
          if(length>22*1024*1024) response.destroy(new Error('response limit'));
          else chunks.push(chunk);
        });
        response.on('end',()=>{
          const status = response.statusCode ?? 500;
          if(status!==200) return resolve({ status });
          try {
            const encoded=JSON.parse(Buffer.concat(chunks).toString()).data?.[0]?.b64_json;
            if(typeof encoded!=='string') return reject(new Error('missing image'));
            resolve({ status, bytes: Buffer.from(encoded,'base64') });
          } catch(error){ reject(error); }
        });
      });
      req.on('error',reject);
      req.end(payload);
    });
  };

  let result = await requestImage(preferredSize).catch((error: unknown)=>{
    if (error instanceof ServiceUnavailableException) throw error;
    throw new ServiceUnavailableException('Atomflow 生成未返回可用图片，请检查渠道状态后重试。');
  });
  if (result.status === 400 && preferredSize !== '1024x1024') {
    result = await requestImage('1024x1024').catch((error: unknown)=>{
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('Atomflow 生成未返回可用图片，请检查渠道状态后重试。');
    });
  }
  if (result.status !== 200 || !result.bytes) {
    throw new ServiceUnavailableException('Atomflow 图片服务返回 HTTP ' + result.status + '。');
  }
  const bytes = result.bytes;
  if (bytes.length > 16*1024*1024 || !bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) {
    throw new ServiceUnavailableException('Atomflow 返回的 PNG 无效。');
  }
  return bytes;
}
