import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-agent-attachment-e2e-'));
const configPath = join(tempDir, 'runtime.json');
const logPath = join(tempDir, 'runtime.log');
const pidPath = join(tempDir, 'runtime.pid');
const providerConfigPath = join(tempDir, 'providers.json');
const artifactsDir = join(tempDir, 'artifacts');

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${text}`);
  }
  return body;
}

async function runRuntime(args, extraEnv = {}) {
  return execFileAsync('pnpm', ['--filter', '@maxsocial/runtime-cli', 'run', 'runtime', ...args], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      MAXSOCIAL_RUNTIME_CONFIG: configPath,
      MAXSOCIAL_RUNTIME_LOG: logPath,
      MAXSOCIAL_RUNTIME_PID: pidPath,
      MAXSOCIAL_PROVIDER_CONFIG: providerConfigPath,
      MAXSOCIAL_RUNTIME_ARTIFACTS: artifactsDir,
      MAXSOCIAL_LOCAL_CLI_AGENT_TIMEOUT_MS: '120000',
      ...extraEnv
    },
    timeout: 180_000
  });
}

try {
  const owner = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Attachment E2E Smoke',
      email: `attachment-e2e-${id}@example.com`,
      password: 'MaxSocial123!',
      workspaceName: 'Attachment E2E Smoke'
    })
  });
  const ownerHeaders = { authorization: `Bearer ${owner.token}` };

  await cp('/Users/admin/.maxsocial/providers.json', providerConfigPath);
  await runRuntime([
    'runtime',
    'register',
    '--api-url',
    apiUrl,
    '--user-token',
    owner.token,
    '--workspace-id',
    owner.workspaceId,
    '--name',
    'Attachment E2E Runtime',
    '--capability',
    'local_cli_agent'
  ]);

  const firstLine = 'MAXSOCIAL_ATTACHMENT_E2E_FIRST_LINE';
  const sourceText = `${firstLine}\n${'用于验证本地 Codex 读取附件。'.repeat(2500)}`;
  const attachment = await request(`/workspaces/${owner.workspaceId}/agent-input-attachments`, {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      filename: 'e2e-source.txt',
      contentType: 'text/plain',
      content: sourceText
    })
  });
  const task = await request('/agent-tasks', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      attachmentIds: [attachment.id],
      kind: 'local_cli_agent',
      input: {
        prompt: '请读取附件，只回复附件第一行，并在前面加上“附件读取成功：”。',
        agentName: '附件验证助手',
        preferredProviderId: 'codex_cli',
        outputContract: 'natural_chat'
      }
    })
  });

  await runRuntime(['runtime', 'once']);

  const diagnostics = await request(
    `/workspaces/${owner.workspaceId}/agent-tasks/${task.id}/diagnostics`,
    { headers: ownerHeaders }
  );
  const displayText = diagnostics.result?.displayText ?? '';
  if (diagnostics.task.status !== 'completed' || !displayText.includes(firstLine)) {
    throw new Error(`real Codex attachment task did not complete as expected: ${JSON.stringify(diagnostics)}`);
  }
  const progressEvents = diagnostics.timeline.filter((event) => event.metadata?.progress);
  if (
    progressEvents.length === 0 ||
    !progressEvents.some((event) => event.metadata?.category === 'tool') ||
    progressEvents.some((event) => JSON.stringify(event).includes('/private/'))
  ) {
    throw new Error(`real Codex task did not expose a safe chat progress timeline: ${JSON.stringify(progressEvents)}`);
  }

  const materialized = await readFile(
    join(artifactsDir, task.id, 'workdir', 'attachments', '01-e2e-source.txt'),
    'utf8'
  );
  if (materialized !== sourceText) {
    throw new Error('runtime materialized attachment content did not match the uploaded source');
  }

  console.log(displayText);
  console.log(`captured ${progressEvents.length} safe chat progress events`);
  console.log('real local Codex attachment e2e passed');
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
