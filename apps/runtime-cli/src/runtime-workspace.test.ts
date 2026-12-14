import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { materializeRuntimeArtifact, materializeRuntimeTaskWorkspace } from './runtime-artifact-store.js';
import type { AgentTask } from './runtime-client.js';

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-workspace-'));
const previousArtifactsDir = process.env.MAXSOCIAL_RUNTIME_ARTIFACTS;

const task: AgentTask = {
  id: 'task_skill_bundle',
  workspaceId: 'workspace_1',
  kind: 'mock_media_render',
  status: 'running',
  input: {
    brief: 'Create a short video draft.',
    attachments: [
      {
        id: 'attachment_1',
        filename: 'source-notes.txt',
        contentType: 'text/plain',
        byteSize: 18,
        downloadPath: '/runtime/attachments/attachment_1/content'
      }
    ],
    virtualEmployee: {
      id: 'role_1',
      role: 'chief_editor',
      name: 'Chief Editor',
      instructions: 'Keep the editorial angle sharp.'
    },
    skillBundle: {
      source: 'workspace',
      skills: [
        {
          id: 'skill_1',
          slug: 'doubao-voice',
          name: 'Doubao Voice',
          content: '# Doubao Voice\n\nUse the configured local voice provider.'
        }
      ]
    }
  }
};

try {
  process.env.MAXSOCIAL_RUNTIME_ARTIFACTS = tempDir;

  const downloadedAttachmentIds: string[] = [];
  const workspace = await materializeRuntimeTaskWorkspace(task, {
    downloadAttachment: async (attachmentId) => {
      downloadedAttachmentIds.push(attachmentId);
      return Buffer.from('attachment content');
    }
  });
  const taskJson = JSON.parse(await readFile(join(workspace.inputDir, 'task.json'), 'utf8'));
  const employeeJson = JSON.parse(await readFile(join(workspace.inputDir, 'virtual-employee.json'), 'utf8'));
  const skillBundleJson = JSON.parse(await readFile(join(workspace.inputDir, 'skill-bundle.json'), 'utf8'));
  const skillMarkdown = await readFile(join(workspace.inputDir, 'skills', 'doubao-voice.md'), 'utf8');
  const attachmentText = await readFile(join(workspace.workdir, 'attachments', '01-source-notes.txt'), 'utf8');

  assert.equal(workspace.workspaceDir, join(tempDir, task.id));
  assert.equal(workspace.workdir, join(tempDir, task.id, 'workdir'));
  assert.equal(workspace.outputDir, join(tempDir, task.id, 'output'));
  assert.equal(taskJson.id, task.id);
  assert.equal(taskJson.input.brief, 'Create a short video draft.');
  assert.equal(employeeJson.id, 'role_1');
  assert.equal(skillBundleJson.skills[0].slug, 'doubao-voice');
  assert.equal(skillMarkdown.includes('Use the configured local voice provider.'), true);
  assert.deepEqual(downloadedAttachmentIds, ['attachment_1']);
  assert.equal(attachmentText, 'attachment content');
  assert.equal(workspace.attachments[0]?.relativePath, 'attachments/01-source-notes.txt');

  const audioArtifact = await materializeRuntimeArtifact(
    task,
    {
      kind: 'audio',
      filename: 'voice.mp3',
      contentType: 'audio/mpeg',
      byteSize: 3,
      contentBase64: Buffer.from([0x49, 0x44, 0x33]).toString('base64'),
      metadata: { provider: 'doubao_voice' }
    },
    { summary: 'real audio bytes' }
  );
  const audioPath = audioArtifact.storageUrl?.replace('file://', '');
  assert.ok(audioPath);
  assert.deepEqual(await readFile(audioPath), Buffer.from([0x49, 0x44, 0x33]));
  assert.equal('contentBase64' in audioArtifact, false);
  assert.equal(audioArtifact.byteSize, 3);

  const renderedPath = join(tempDir, 'rendered.mp4');
  await writeFile(renderedPath, Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]));
  const videoArtifact = await materializeRuntimeArtifact(
    task,
    {
      kind: 'video',
      filename: 'final.mp4',
      contentType: 'video/mp4',
      byteSize: 0,
      localFilePath: renderedPath,
      metadata: { provider: 'hyperframes' }
    },
    { summary: 'real render file' }
  );
  const videoPath = videoArtifact.storageUrl?.replace('file://', '');
  assert.ok(videoPath);
  assert.deepEqual(await readFile(videoPath), Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]));
  assert.equal('localFilePath' in videoArtifact, false);
  assert.equal(videoArtifact.byteSize, 8);
} finally {
  if (previousArtifactsDir === undefined) {
    delete process.env.MAXSOCIAL_RUNTIME_ARTIFACTS;
  } else {
    process.env.MAXSOCIAL_RUNTIME_ARTIFACTS = previousArtifactsDir;
  }

  await rm(tempDir, { recursive: true, force: true });
}

console.log('runtime workspace tests passed');
