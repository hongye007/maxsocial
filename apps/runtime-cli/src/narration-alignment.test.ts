import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { materializeAlignmentInputs } from './narration-alignment.js';
import type { AgentTask } from './runtime-client.js';

const directory = await mkdtemp(join(tmpdir(), 'alignment-input-'));
try {
  const bytes = Buffer.from('pinned input');
  const sources = (['video', 'audio', 'subtitles'] as const).map(kind => ({ versionId: kind, kind,
    filename: '../../untrusted-path', sha256: createHash('sha256').update(bytes).digest('hex'), byteSize: bytes.length }));
  const task: AgentTask = { id: 'task', workspaceId: 'workspace', kind: 'render', status: 'running', input: { conversationAlignment: { sources } } };
  await materializeAlignmentInputs(task, directory, async () => bytes);
  assert.equal(await readFile(join(directory, 'source.srt'), 'utf8'), bytes.toString());
  await assert.rejects(materializeAlignmentInputs(task, directory, async () => Buffer.from('corrupt input')), /checksum/);
  await assert.rejects(materializeAlignmentInputs({ ...task, input: { conversationAlignment: { sources: [sources[0]] } } }, directory, async () => bytes), /Invalid/);
  console.log('PASS pinned alignment downloads reject corruption and ignore request filenames');
} finally { await rm(directory, { recursive: true, force: true }); }
