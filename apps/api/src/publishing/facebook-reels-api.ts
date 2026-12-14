import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';

export const facebookPageIdSchema = z.string().regex(/^\d{1,30}$/u);
const graph = 'https://graph.facebook.com';
const videoResult = z.object({ success: z.literal(true) });
const phase = z.object({ status: z.string(), publish_status: z.string().optional() });

export function readFacebookConfig() {
  const appId = process.env.MAXSOCIAL_FACEBOOK_APP_ID;
  const secret = process.env.MAXSOCIAL_FACEBOOK_APP_SECRET;
  const redirect = process.env.MAXSOCIAL_FACEBOOK_REDIRECT_URI;
  const version = process.env.MAXSOCIAL_FACEBOOK_GRAPH_VERSION;
  if (!appId || !secret || !redirect || !version || !/^v\d+\.\d+$/u.test(version)) {
    return null;
  }
  return { appId, secret, redirect, version };
}

export function facebookConfig() {
  const config = readFacebookConfig();
  if (!config) throw new ServiceUnavailableException('Facebook Page OAuth and Graph API version are not configured.');
  return config;
}

export class FacebookGraphError extends Error {
  constructor(readonly status: number, readonly code: number | undefined) {
    super(`Facebook returned HTTP ${status}${code ? ` (Graph API code ${code})` : ''}.`);
  }
}

export class FacebookReelsApi {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async getPages(code: string) {
    const { appId, secret, redirect } = facebookConfig();
    const schema = z.object({ access_token: z.string().min(1) });
    const short = schema.parse(await this.request('/oauth/access_token', {
      client_id: appId, client_secret: secret, redirect_uri: redirect, code
    }));
    const user = schema.parse(await this.request('/oauth/access_token', {
      grant_type: 'fb_exchange_token', client_id: appId, client_secret: secret, fb_exchange_token: short.access_token
    }));
    const pageList = z.object({
      data: z.array(z.object({ id: facebookPageIdSchema, name: z.string().min(1), access_token: z.string().min(1), tasks: z.array(z.string()) })),
      paging: z.object({ next: z.string().optional(), cursors: z.object({ after: z.string().optional() }).optional() }).optional()
    });
    const pages = new Map<string, z.infer<typeof pageList>['data'][number]>();
    let after: string | undefined;
    for (let i = 0; i < 10; i++) {
      const result: z.infer<typeof pageList> = pageList.parse(await this.request('/me/accounts', {
        fields: 'id,name,access_token,tasks', limit: '50', ...(after ? { after } : {})
      }, user.access_token));
      for (const page of result.data) {
        if (page.tasks.some((task) => task === 'CREATE_CONTENT' || task === 'MANAGE')) pages.set(page.id, page);
      }
      after = result.paging?.cursors?.after;
      if (!result.paging?.next || !after) break;
    }
    return [...pages.values()];
  }

  async page(token: string) {
    return z.object({ id: facebookPageIdSchema, name: z.string() }).parse(
      await this.request('/me', { fields: 'id,name' }, token)
    );
  }

  async start(token: string) {
    const result = z.object({ video_id: facebookPageIdSchema, upload_url: z.string() }).parse(
      await this.request('/me/video_reels', { upload_phase: 'start' }, token, 'POST')
    );
    return { id: result.video_id, url: trustedReelUploadUrl(result.upload_url, result.video_id) };
  }

  async transfer(token: string, id: string, url: string, bytes: Uint8Array<ArrayBuffer>) {
    const response = await this.fetcher(trustedReelUploadUrl(url, id), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120_000),
      headers: { authorization: `OAuth ${token}`, 'content-type': 'application/octet-stream', offset: '0', file_size: String(bytes.length) },
      body: bytes
    });
    videoResult.parse(await parseResponse(response));
  }

  async publish(token: string, id: string, copy: { title: string; body: string }) {
    videoResult.parse(await this.request('/me/video_reels', {
      upload_phase: 'finish', video_id: facebookPageIdSchema.parse(id), video_state: 'PUBLISHED',
      ...(copy.title ? { title: copy.title } : {}), ...(copy.body ? { description: copy.body } : {})
    }, token, 'POST'));
  }

  async status(token: string, id: string) {
    return z.object({
      id: facebookPageIdSchema, permalink_url: z.string().nullish(),
      status: z.object({
        video_status: z.string(), uploading_phase: phase.optional(),
        processing_phase: phase.optional(), publishing_phase: phase.optional()
      })
    }).parse(await this.request(`/${facebookPageIdSchema.parse(id)}`, { fields: 'status,permalink_url' }, token));
  }

  private async request(path: string, fields: Record<string, string>, token?: string, method = 'GET') {
    const url = new URL(`${graph}/${facebookConfig().version}${path}`);
    const params = new URLSearchParams(fields);
    if (method === 'GET') url.search = params.toString();
    const response = await this.fetcher(url, {
      method, redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
      body: method === 'POST' ? params : undefined
    });
    return parseResponse(response);
  }
}

async function parseResponse(response: Response) {
  const data: unknown = await response.json().catch(() => null);
  const graphError = z.object({ error: z.object({ code: z.number().optional() }) }).safeParse(data);
  if (!response.ok || graphError.success) throw new FacebookGraphError(response.status, graphError.data?.error.code);
  return data;
}

function trustedReelUploadUrl(value: string, id: string) {
  const url = URL.parse(value);
  if (!url || url.origin !== 'https://rupload.facebook.com' || url.username || url.password || url.search || url.hash
    || !new RegExp(`^/video-upload/v[0-9]+[.][0-9]+/${facebookPageIdSchema.parse(id)}$`, 'u').test(url.pathname)) {
    throw new BadGatewayException('Facebook returned an invalid Reel upload URL.');
  }
  return url.href;
}
