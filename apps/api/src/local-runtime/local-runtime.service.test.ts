import assert from 'node:assert/strict';
import { agentInputAttachmentMaxBytes } from '@maxsocial/shared';

import {
  createCliDeviceInventory,
  LocalRuntimeService,
  readEffectiveRuntimeCapabilities,
  resolveAgentSetup,
  runtimeCanClaimPreferredProvider
} from './local-runtime.service.js';
import { cliModelInputSchema, readCliModels } from './default-cli.js';

const capabilities = readEffectiveRuntimeCapabilities(
  ['mock_media_render', 'voiceover', 'render', 'media_pipeline'],
  [
    {
      providerId: 'codex_cli',
      capabilities: ['local_cli_agent'],
      configured: true,
      credentialMode: 'none',
      settingKeys: [],
      profiles: [
        {
          id: 'auto_codex_cli',
          displayName: 'Codex CLI Auto',
          commandName: 'codex',
          fixedArgs: [],
          enabled: true,
          isDefault: true
        }
      ]
    },
    {
      providerId: 'doubao_voice',
      capabilities: ['voiceover'],
      configured: false,
      credentialMode: 'local_env',
      credentialEnv: 'DOUBAO_API_KEY',
      credentialAvailable: false,
      settingKeys: ['speaker']
    }
  ]
);

assert.deepEqual(capabilities, ['local_cli_agent', 'media_pipeline', 'mock_media_render', 'render', 'voiceover']);

const runtimeWithCodex = {
  providerManifest: [
    {
      providerId: 'codex_cli',
      capabilities: ['local_cli_agent'],
      configured: true,
      credentialMode: 'none',
      settingKeys: []
    }
  ]
};

const runtimeWithClaude = {
  providerManifest: [
    {
      providerId: 'claude_cli',
      capabilities: ['local_cli_agent'],
      configured: true,
      credentialMode: 'none',
      settingKeys: []
    }
  ]
};

assert.equal(runtimeCanClaimPreferredProvider(runtimeWithCodex, 'codex_cli'), true);
assert.equal(runtimeCanClaimPreferredProvider(runtimeWithCodex, 'local_cli_agent'), true);
assert.equal(runtimeCanClaimPreferredProvider(runtimeWithCodex, null), true);
assert.equal(runtimeCanClaimPreferredProvider(runtimeWithClaude, 'codex_cli'), false);

const cliInventory = createCliDeviceInventory([
  { ...runtimeWithCodex, id: 'older', name: 'Older computer', status: 'online', disabledAt: null },
  { ...runtimeWithClaude, id: 'fresh', name: 'Current computer', status: 'online', disabledAt: null }
], new Set(['fresh']));
assert.deepEqual(cliInventory, [
  { id: 'older', name: 'Older computer', status: 'offline', providers: [{ id: 'codex_cli', detected: true, ready: true, isDefault: false }] },
  { id: 'fresh', name: 'Current computer', status: 'online', providers: [{ id: 'claude_cli', detected: true, ready: true, isDefault: false }] }
]);

assert.equal(resolveAgentSetup('负责选题', '负责选题'), '负责选题');
assert.equal(
  resolveAgentSetup('负责选题', '像资深主编一样判断，并给出可执行建议。'),
  '负责选题\n\n像资深主编一样判断，并给出可执行建议。'
);

assert.deepEqual(cliModelInputSchema.parse({ providerId: 'codex_cli', model: ' gpt-5.1-codex ' }), { providerId: 'codex_cli', model: 'gpt-5.1-codex' });
assert.deepEqual(cliModelInputSchema.parse({ providerId: 'opencode_cli', model: 'anthropic/claude-sonnet-5' }).model, 'anthropic/claude-sonnet-5');
assert.equal(cliModelInputSchema.parse({ providerId: 'claude_cli', model: '' }).model, null);
assert.equal(cliModelInputSchema.parse({ providerId: 'claude_cli', model: null }).model, null);
for (const model of ['--dangerously-skip-permissions', 'a;rm -rf /', 'x'.repeat(129)]) {
  assert.equal(cliModelInputSchema.safeParse({ providerId: 'claude_cli', model }).success, false);
}
assert.equal(cliModelInputSchema.safeParse({ providerId: 'unknown_cli', model: 'x' }).success, false);
const storedModels = { value: { codex_cli: 'gpt-5', claude_cli: '-bad', mystery_cli: 'x' } };
assert.deepEqual(await readCliModels({ systemSetting: { findUnique: async () => storedModels } } as never, 'workspace'), { codex_cli: 'gpt-5' });

const attachmentScopeChecks: string[][] = [];
let persistedAttachmentBytes = 0;
const attachmentService = {
  workspaceAccess: { requireMembership: async (...scope: string[]) => { attachmentScopeChecks.push(scope); } },
  persistAgentInputAttachment: async (_user: string, _workspace: string, _filename: string, _type: string, bytes: Buffer) => {
    persistedAttachmentBytes = bytes.byteLength;
    return { byteSize: bytes.byteLength };
  }
};
const attach = (contentBase64: string) => LocalRuntimeService.prototype.createTextAttachment.call(attachmentService as never,
  'user', 'workspace', { filename: 'long-page.png', contentType: 'image/png', contentBase64 });
await attach(Buffer.alloc(2 * 1024 * 1024).toString('base64'));
assert.equal(persistedAttachmentBytes, 2 * 1024 * 1024);
await attach(Buffer.alloc(agentInputAttachmentMaxBytes).toString('base64'));
assert.equal(persistedAttachmentBytes, agentInputAttachmentMaxBytes);
await assert.rejects(attach(Buffer.alloc(agentInputAttachmentMaxBytes + 1).toString('base64')), /20 MB/);
assert.equal(attachmentScopeChecks.length, 3);
assert.deepEqual(attachmentScopeChecks[0], ['user', 'workspace']);

console.log('local runtime service tests passed');

const mediaPin = {versionId:'image-version',filename:'page.png',contentType:'image/png',byteSize:18*1024*1024,sha256:'a'.repeat(64)};
let mediaQuery: unknown;
const mediaTask = {kind:'project_copilot',status:'running',projectId:'project',input:{projectMediaPins:[mediaPin]}};
const mediaService = {
  requireRuntime: async () => ({id:'runtime',workspaceId:'workspace'}),
  requireRuntimeTask: async (...ids: string[]) => {assert.deepEqual(ids,['runtime','workspace','task']);return mediaTask;},
  prisma: {fileVersion:{findFirst:async (query: unknown) => {mediaQuery=query;return null;}}}
};
const getMedia = (version = 'image-version') => LocalRuntimeService.prototype.readProjectMediaInput.call(mediaService as never,'token','task',version);
await assert.rejects(getMedia('unapproved'),/not pinned/);
assert.equal(mediaQuery,undefined);
await assert.rejects(getMedia(),/unavailable/);
const mediaWhere = (mediaQuery as unknown as {where: Record<string,unknown>}).where;
assert.equal(mediaWhere.workspaceId,'workspace');
assert.equal(mediaWhere.sha256,mediaPin.sha256);
assert.equal(mediaWhere.byteSize,mediaPin.byteSize);
assert.deepEqual(mediaWhere.references,{some:{workspaceId:'workspace',projectId:'project',role:{in:['library_upload','library_shared']}}});
mediaTask.status='completed';
await assert.rejects(getMedia(),/not active/);
console.log('Project media downloads enforce task status, exact pins and workspace/project scope');
