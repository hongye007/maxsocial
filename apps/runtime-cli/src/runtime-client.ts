import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export interface RegisteredRuntime {
  runtime: {
    id: string;
    workspaceId: string;
    name: string;
    provider: string;
    capabilities: unknown;
  };
  token: string;
}

export interface AgentTask {
  projectId?: string | null;
  id: string;
  workspaceId: string;
  kind: string;
  input: Record<string, unknown>;
  status: string;
  projectRevisionId?: string | null;
  capabilityGrantId?: string | null;
  runtimeId?: string | null;
  inputDigest?: string | null;
  activeRunId?: string | null;
  leaseExpiresAt?: string | null;
  leaseDurationMs?: number;
  retryOfTaskId?: string | null;
  rootTaskId?: string | null;
  retryMode?: string | null;
  attempt?: number;
}

export interface AgentRun {
  id: string;
  status: string;
}

export interface AgentArtifactInput {
  clientKey?: string;
  runId: string;
  kind: string;
  filename: string;
  contentType: string;
  byteSize: number;
  storageUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface RuntimeProviderManifestEntry {
  providerId: string;
  capabilities: string[];
  configured: boolean;
  credentialMode?: 'none' | 'local_env';
  credentialEnv?: string;
  credentialAvailable?: boolean;
  settingKeys: string[];
  profiles?: Array<{
    id: string;
    displayName: string;
    commandName: string;
    fixedArgs: string[];
    enabled: boolean;
    isDefault: boolean;
  }>;
  updatedAt?: string;
}

export type RuntimeDiagnosticReport = Record<string, unknown>;

export class RuntimeClientError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly responseBody: unknown
  ) {
    super(message);
    this.name = 'RuntimeClientError';
  }
}

export class RuntimeClient {
  constructor(private readonly apiUrl: string, private readonly requestTimeoutMs = 5000) {}

  registerRuntime(input: {
    userToken: string;
    workspaceId: string;
    name: string;
    provider: string;
    capabilities: string[];
  }): Promise<RegisteredRuntime> {
    return this.request('/agent-runtimes', {
      method: 'POST',
      token: input.userToken,
      body: {
        workspaceId: input.workspaceId,
        name: input.name,
        provider: input.provider,
        capabilities: input.capabilities
      }
    });
  }

  heartbeat(runtimeToken: string, capabilities?: string[], providers?: RuntimeProviderManifestEntry[]) {
    return this.request('/runtime/heartbeat', {
      method: 'POST',
      token: runtimeToken,
      body: {
        ...(capabilities ? { capabilities: [...new Set([...capabilities, 'task_lease_v1'])] } : {}),
        ...(providers ? { providers } : {})
      }
    });
  }

  reportDiagnostics(runtimeToken: string, report: RuntimeDiagnosticReport) {
    return this.request('/runtime/diagnostics', {
      method: 'POST',
      token: runtimeToken,
      body: report
    });
  }

  getSupportBundle(runtimeToken: string): Promise<Record<string, unknown>> {
    return this.request('/runtime/support-bundle', {
      method: 'GET',
      token: runtimeToken
    });
  }

  getReadiness(runtimeToken: string): Promise<Record<string, unknown>> {
    return this.request('/runtime/readiness', {
      method: 'GET',
      token: runtimeToken
    });
  }

  async claimTask(runtimeToken: string, capabilities?: string[], requestKey = randomUUID()): Promise<{ task: AgentTask | null; run: AgentRun | null }> {
    const started = Date.now();
    const result = await this.request<{ task: AgentTask | null; run: AgentRun | null }>('/runtime/tasks/claim', { method: 'POST', token: runtimeToken, body: { capabilities, requestKey } });
    if (result.task?.leaseDurationMs !== undefined) result.task.leaseDurationMs = Math.max(0, result.task.leaseDurationMs - (Date.now() - started));
    return result;
  }

  async downloadAttachment(runtimeToken: string, attachmentId: string): Promise<Uint8Array> {
    const path = `/runtime/attachments/${encodeURIComponent(attachmentId)}/content`;
    const response = await fetch(`${this.apiUrl}${path}`, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${runtimeToken}`
      }
    });

    if (!response.ok) {
      const text = await response.text();
      let body: unknown = text;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        // Keep the plain response body for diagnostics.
      }
      const message = readResponseMessage(body) ?? `${path} returned ${response.status}`;
      throw new RuntimeClientError(message, response.status, body);
    }

    return new Uint8Array(await response.arrayBuffer());
  }

  async remotionVoice(token: string, taskId: string, runId: string, signal: AbortSignal) {
    const response = await fetch(`${this.apiUrl}/runtime/tasks/${encodeURIComponent(taskId)}/remotion-voice`, {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ runId }), signal
    });
    const body = await response.json();
    if (!response.ok) throw new Error(readResponseMessage(body) ?? `ElevenLabs 配音失败（HTTP ${response.status}）。`);
    return body as import('./mixed-source-video.js').MixedSourceVoice;
  }

  async remotionIllustration(token: string, taskId: string, runId: string, section: number, signal: AbortSignal) {
    const response = await fetch(`${this.apiUrl}/runtime/tasks/${encodeURIComponent(taskId)}/remotion-illustration`, {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ runId, section }), signal
    });
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      throw new Error(readResponseMessage(body) ?? `Atomflow 请求失败（HTTP ${response.status}）。`);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  async graphicIllustration(token: string, taskId: string, runId: string, section: number, signal: AbortSignal) {
    const response = await fetch(`${this.apiUrl}/runtime/tasks/${encodeURIComponent(taskId)}/graphic-illustration`, {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ runId, section }), signal
    });
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      throw new Error(readResponseMessage(body) ?? `Atomflow 请求失败（HTTP ${response.status}）。`);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  async mixedSourceVoice(token: string, taskId: string, signal: AbortSignal) {
    const response = await fetch(`${this.apiUrl}/runtime/tasks/${encodeURIComponent(taskId)}/mixed-source-voice`, {
      method: 'POST', headers: { authorization: 'Bearer ' + token }, signal
    });
    if (!response.ok) throw new Error(`ElevenLabs narration failed (HTTP ${response.status}).`);
    return await response.json() as import('./mixed-source-video.js').MixedSourceVoice;
  }

  async githubNarration(token: string, taskId: string, signal: AbortSignal) {
    const response = await fetch(`${this.apiUrl}/runtime/tasks/${encodeURIComponent(taskId)}/github-narration`, {
      method: 'POST', headers: { authorization: 'Bearer ' + token }, signal
    });
    const body = await response.json();
    if (!response.ok) throw new Error(readResponseMessage(body) ?? `ElevenLabs 配音失败（HTTP ${response.status}）。`);
    return body as import('./github-v2-narration.js').GithubNarration;
  }

  async downloadMixedMaterial(token: string, taskId: string, versionId: string, signal: AbortSignal): Promise<Uint8Array> {
    const response = await fetch(`${this.apiUrl}/runtime/tasks/${encodeURIComponent(taskId)}/material-inputs/${encodeURIComponent(versionId)}/content`,
      { headers: { authorization: 'Bearer ' + token }, signal });
    const size = Number(response.headers.get('content-length'));
    if (!response.ok || size <= 0 || size > 20_000_000) throw new Error('Pinned library material unavailable.');
    return new Uint8Array(await response.arrayBuffer());
  }

  async downloadAlignmentInput(runtimeToken: string, taskId: string, versionId: string, signal?: AbortSignal): Promise<Uint8Array> {
    const response = await fetch(`${this.apiUrl}/runtime/tasks/${encodeURIComponent(taskId)}/alignment-inputs/${encodeURIComponent(versionId)}/content`, {
      headers: { authorization: 'Bearer ' + runtimeToken }, signal: signal ?? AbortSignal.timeout(60000)
    });
    if (!response.ok) throw new Error(`Pinned alignment input unavailable: HTTP ${response.status}`);
    const size = Number(response.headers.get('content-length'));
    if (!Number.isFinite(size) || size <= 0 || size > 200 * 1024 * 1024) throw new Error('Invalid alignment input size.');
    return new Uint8Array(await response.arrayBuffer());
  }

  workspaceTool(token:string,taskId:string,body:unknown){return this.request(`/runtime/tasks/${taskId}/workspace-tools`,{method:'POST',token,body});}

  async downloadProjectMedia(token: string, taskId: string, versionId: string, signal?: AbortSignal): Promise<Uint8Array> {
    const response = await fetch(`${this.apiUrl}/runtime/tasks/${encodeURIComponent(taskId)}/project-media/${encodeURIComponent(versionId)}/content`,
      {headers: {authorization: 'Bearer ' + token}, signal: signal ?? AbortSignal.timeout(60000)});
    const size = Number(response.headers.get('content-length'));
    if (!response.ok || !Number.isInteger(size) || size <= 0 || size > 32 * 1024 * 1024) throw Error('Pinned project image is unavailable.');
    return new Uint8Array(await response.arrayBuffer());
  }

  appendEvent(runtimeToken: string, taskId: string, input: {
    runId: string;
    level: 'info' | 'warning' | 'error';
    message: string;
    metadata?: Record<string, unknown>;
  }) {
    return this.request(`/runtime/tasks/${taskId}/events`, {
      method: 'POST',
      token: runtimeToken,
      body: input
    });
  }

  appendArtifact(runtimeToken: string, taskId: string, input: AgentArtifactInput) {
    return this.request(`/runtime/tasks/${taskId}/artifacts`, {
      method: 'POST',
      token: runtimeToken,
      body: input
    });
  }

  async renewTaskLease(runtimeToken: string, taskId: string, input: { runId: string; phase: 'executing' | 'finalizing'; resumeFinalization?: boolean }): Promise<{ status: string; cancelRequested: boolean; leaseExpiresAt: string | null; leaseDurationMs?: number; phase: string | null }> {
    const started = Date.now();
    const result = await this.request<{ status: string; cancelRequested: boolean; leaseExpiresAt: string | null; leaseDurationMs?: number; phase: string | null }>(`/runtime/tasks/${taskId}/lease`, { method: 'POST', token: runtimeToken, body: input });
    if (result.leaseDurationMs !== undefined) result.leaseDurationMs = Math.max(0, result.leaseDurationMs - (Date.now() - started));
    return result;
  }

  async uploadArtifactContent(
    runtimeToken: string,
    taskId: string,
    artifactId: string,
    path: string,
    signal?: AbortSignal,
    onProgress?: (progress: { uploadedBytes: number; totalBytes: number; chunkIndex: number; chunkTotal: number }) => void
  ) {
    const bytes = new Uint8Array(await readFile(path));
    const chunkSize = uploadChunkBytes();
    const url = `${this.apiUrl}/runtime/tasks/${taskId}/artifacts/${artifactId}/content`;
    const putOnce = async (body: Uint8Array<ArrayBuffer>, headers: Record<string, string>, label: string, extraMs = 0) => {
      const timeoutMs = uploadTimeoutMs(body.byteLength) + extraMs;
      const response = await fetch(url, {
        method: 'PUT',
        headers: { authorization: `Bearer ${runtimeToken}`, 'content-type': 'application/octet-stream', ...headers },
        body,
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).trim().slice(0, 300);
        throw new RuntimeClientError(`${label} upload failed (${response.status})${detail ? `: ${detail}` : '.'}`, response.status, null);
      }
      return response.json();
    };
    if (bytes.byteLength <= chunkSize) {
      return retryUpload(() => putOnce(bytes, {}, 'Artifact', 60000), signal);
    }
    const chunkTotal = Math.ceil(bytes.byteLength / chunkSize);
    const chunkBounds = (index: number) => {
      const start = index * chunkSize;
      return { start, end: Math.min(bytes.byteLength, start + chunkSize) };
    };
    let lastResult: unknown = undefined;
    // Up to 3 passes: a final-chunk 409 means the server is missing parts, so re-read status and resend only those.
    for (let pass = 0; pass < 3; pass += 1) {
      signal?.throwIfAborted();
      const status = await this.getArtifactChunkStatus(runtimeToken, taskId, artifactId, chunkTotal);
      if (status.committed) {
        onProgress?.({ uploadedBytes: bytes.byteLength, totalBytes: bytes.byteLength, chunkIndex: chunkTotal - 1, chunkTotal });
        return { id: artifactId, committed: true, resumed: true };
      }
      const received = new Set(status.parts.filter(part => {
        const { start, end } = chunkBounds(part.index);
        return part.index < chunkTotal - 1 && part.size === end - start;
      }).map(part => part.index));
      let uploadedBytes = [...received].reduce((sum, index) => { const { start, end } = chunkBounds(index); return sum + (end - start); }, 0);
      if (received.size) onProgress?.({ uploadedBytes, totalBytes: bytes.byteLength, chunkIndex: Math.max(...received), chunkTotal });
      try {
        for (let chunkIndex = 0; chunkIndex < chunkTotal; chunkIndex += 1) {
          if (received.has(chunkIndex)) continue;
          signal?.throwIfAborted();
          const { start, end } = chunkBounds(chunkIndex);
          const isLast = chunkIndex === chunkTotal - 1;
          lastResult = await retryUpload(() => putOnce(
            bytes.subarray(start, end),
            { 'x-maxsocial-chunk-index': String(chunkIndex), 'x-maxsocial-chunk-total': String(chunkTotal) },
            `Artifact chunk ${chunkIndex + 1}/${chunkTotal}`,
            // The last chunk also assembles, checksums and probes the full file on the server.
            isLast ? 90000 : 0
          ), signal);
          uploadedBytes += end - start;
          onProgress?.({ uploadedBytes, totalBytes: bytes.byteLength, chunkIndex, chunkTotal });
        }
        return lastResult;
      } catch (error) {
        if (error instanceof RuntimeClientError && error.statusCode === 409 && pass < 2) continue;
        throw error;
      }
    }
    return lastResult;
  }

  /** Server-side record of received chunk parts; older servers without the endpoint simply report none. */
  async getArtifactChunkStatus(runtimeToken: string, taskId: string, artifactId: string, chunkTotal: number): Promise<{ committed: boolean; parts: Array<{ index: number; size: number }> }> {
    try {
      return await this.request(`/runtime/tasks/${taskId}/artifacts/${artifactId}/content/chunks?total=${chunkTotal}`, { method: 'GET', token: runtimeToken, timeoutMs: 30000 });
    } catch (error) {
      if (error instanceof RuntimeClientError && error.statusCode === 404) return { committed: false, parts: [] };
      throw error;
    }
  }

  completeTask(runtimeToken: string, taskId: string, input: {
    runId: string;
    status: 'completed';
    completionKey?: string;
    result: Record<string, unknown>;
  } | {
    runId: string;
    status: 'failed';
    completionKey?: string;
    failureCode?: 'timeout' | 'execution_failed';
    failureReason: string;
  } | { runId: string; status: 'cancelled'; completionKey?: string; failureReason?: string }) {
    return this.request(`/runtime/tasks/${taskId}/complete`, {
      method: 'POST',
      token: runtimeToken,
      body: input
    });
  }

  private async request<T>(path: string, options: {
    method: 'GET' | 'POST';
    token: string;
    body?: unknown;
    timeoutMs?: number;
  }): Promise<T> {
    const bodyKeys = options.body && typeof options.body === 'object' ? options.body as Record<string, unknown> : {};
    const safe = options.method === 'GET' || path === '/runtime/heartbeat' || path.endsWith('/lease') || Boolean(bodyKeys.requestKey || bodyKeys.clientKey || bodyKeys.completionKey);
    // Lease, heartbeat, artifact metadata and completion share the uplink with large uploads; a short timeout
    // there turns a busy-but-healthy connection into a lost lease.
    const critical = path === '/runtime/heartbeat' || path.endsWith('/lease') || path.endsWith('/complete') || path.endsWith('/artifacts');
    const timeoutMs = options.timeoutMs ?? (critical ? Math.max(this.requestTimeoutMs, 30000) : this.requestTimeoutMs);
    return retryTransport(async () => {
      const response = await fetch(`${this.apiUrl}${path}`, {
      signal: AbortSignal.timeout(timeoutMs),
      method: options.method,
      headers: {
        authorization: `Bearer ${options.token}`,
        'content-type': 'application/json'
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
    });

    const text = await response.text();
    const body = text ? JSON.parse(text) : null;

    if (!response.ok) {
      const message = readResponseMessage(body) ?? `${path} returned ${response.status}`;
      throw new RuntimeClientError(message, response.status, body);
    }

    return body as T;
    }, safe);
  }
}

function readResponseMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return null;
  }

  const message = (body as Record<string, unknown>).message;
  return typeof message === 'string' ? message : null;
}

async function retryTransport<T>(operation: () => Promise<T>, safe: boolean): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (!safe || attempt >= 2 || (error instanceof RuntimeClientError && error.statusCode < 500 && error.statusCode !== 408 && error.statusCode !== 429)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
}

/** Upload chunk size: small enough that one chunk finishes on a ~10 KB/s uplink and lease renewals can interleave. */
export function uploadChunkBytes(env: NodeJS.ProcessEnv = process.env) {
  const configured = Number(env.MAXSOCIAL_UPLOAD_CHUNK_BYTES);
  if (Number.isInteger(configured) && configured >= 128 * 1024 && configured <= 8 * 1024 * 1024) return configured;
  return 512 * 1024;
}

/** Per-request upload timeout scaled to payload: assumes a worst-case ~4 KB/s uplink, never below 60 s. */
export function uploadTimeoutMs(byteLength: number) {
  return Math.max(60000, Math.ceil(byteLength / 4096) * 1000);
}

/** Uploads are idempotent per chunk, so retry transport failures patiently with backoff; 4xx (except 408/429) fail fast. */
async function retryUpload<T>(operation: () => Promise<T>, signal?: AbortSignal, maxAttempts = 6): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      signal?.throwIfAborted();
      const clientError = error instanceof RuntimeClientError && error.statusCode < 500 && error.statusCode !== 408 && error.statusCode !== 429;
      if (clientError || attempt >= maxAttempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.min(15000, 1000 * 2 ** attempt)));
    }
  }
}
