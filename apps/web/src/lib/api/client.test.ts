import assert from 'node:assert/strict';

import { ApiError, apiRequest, clearApiCache, getApiTimeoutMessage, isLocalApiBaseUrl } from './client';

assert.equal(isLocalApiBaseUrl('http://localhost:4000'), true);
assert.equal(isLocalApiBaseUrl('http://127.0.0.1:4000'), true);
assert.equal(isLocalApiBaseUrl('https://openwic.com/api'), false);

assert.equal(getApiTimeoutMessage('http://localhost:4000'), '请求超时，请检查本地服务后重试。');
assert.equal(getApiTimeoutMessage('https://openwic.com/api'), '云端服务响应超时，请检查网络连接或代理设置后重试。');

const originalFetch = globalThis.fetch;

async function run() {
  try {
    // 1. Retries GET once on transient network error and succeeds
    let getAttempts = 0;
    globalThis.fetch = (async () => {
      getAttempts += 1;
      if (getAttempts === 1) {
        throw new TypeError('Failed to fetch');
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const getResult = await apiRequest<{ ok: boolean }>('/health', { token: null });
    assert.deepEqual(getResult, { ok: true });
    assert.equal(getAttempts, 2);

    // 2. Does not retry POST mutations on network error
    let postAttempts = 0;
    globalThis.fetch = (async () => {
      postAttempts += 1;
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    await assert.rejects(() => apiRequest('/projects', { method: 'POST', body: {}, token: null }), TypeError);
    assert.equal(postAttempts, 1);

    // 3. Does not retry GET on HTTP 401 ApiError
    let authAttempts = 0;
    globalThis.fetch = (async () => {
      authAttempts += 1;
      return new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
    }) as typeof fetch;

    await assert.rejects(
      () => apiRequest('/auth/me', { token: null }),
      (error: unknown) => error instanceof ApiError && error.status === 401
    );
    assert.equal(authAttempts, 1);

    // 4. Retries GET once on timeout abort and surfaces normalized timeout error if both fail
    let timeoutAttempts = 0;
    globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
      timeoutAttempts += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    }) as typeof fetch;

    await assert.rejects(
      () => apiRequest('/auth/me', { token: null, timeoutMs: 30, retries: 1 }),
      (error: unknown) => error instanceof Error && error.message.includes('超时')
    );
    assert.equal(timeoutAttempts, 2);

    // 5. Deduplicates concurrent GET /auth/me and caches subsequent reads within TTL
    clearApiCache(true);
    let meFetches = 0;
    globalThis.fetch = (async () => {
      meFetches += 1;
      return new Response(JSON.stringify({ user: { id: 'u1' } }), { status: 200 });
    }) as typeof fetch;

    const [m1, m2] = await Promise.all([
      apiRequest<{ user: { id: string } }>('/auth/me', { token: 'tok-1' }),
      apiRequest<{ user: { id: string } }>('/auth/me', { token: 'tok-1' })
    ]);
    assert.deepEqual(m1, { user: { id: 'u1' } });
    assert.deepEqual(m2, { user: { id: 'u1' } });
    assert.equal(meFetches, 1);

    const m3 = await apiRequest<{ user: { id: string } }>('/auth/me', { token: 'tok-1' });
    assert.deepEqual(m3, { user: { id: 'u1' } });
    assert.equal(meFetches, 1);

    // 6. Caches list GETs and invalidates them immediately on POST mutation
    let listFetches = 0;
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        listFetches += 1;
        return new Response(JSON.stringify([{ id: `p${listFetches}` }]), { status: 200 });
      }
      return new Response(JSON.stringify({ created: true }), { status: 201 });
    }) as typeof fetch;

    const firstList = await apiRequest<Array<{ id: string }>>('/workspaces/w1/content-projects', { token: 'tok-1' });
    const cachedList = await apiRequest<Array<{ id: string }>>('/workspaces/w1/content-projects', { token: 'tok-1' });
    assert.deepEqual(firstList, [{ id: 'p1' }]);
    assert.deepEqual(cachedList, [{ id: 'p1' }]);
    assert.equal(listFetches, 1);

    await apiRequest('/workspaces/w1/content-projects', { method: 'POST', body: { title: 'new' }, token: 'tok-1' });
    const freshList = await apiRequest<Array<{ id: string }>>('/workspaces/w1/content-projects', { token: 'tok-1' });
    assert.deepEqual(freshList, [{ id: 'p2' }]);
    assert.equal(listFetches, 2);

    console.log('api client retry, timeout, dedupe & cache tests passed');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

void run();
