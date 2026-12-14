import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Prisma } from '@maxsocial/db';
import { remotionRecipeId, websiteResearchSkill } from '@maxsocial/shared';
import { importCreatorArtifacts } from './creator-files.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
const root = await mkdtemp(join(tmpdir(), 'maxsocial-website-artifacts-'));
const previous = process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR;
process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR = root;
const evidence = { workspaceId: 'workspace-a', taskId: 'research-a', skill: { id: websiteResearchSkill.id, version: websiteResearchSkill.version, sha256: websiteResearchSkill.sha256 }, summary: 'Public website', facts: [], assets: [], gaps: [] };
const task = { id: 'render-a', workspaceId: 'workspace-a', projectId: 'project-a', projectRevisionId: 'revision-a', inputDigest: 'digest-a', input: { remotionProduction: {}, websiteEvidence: evidence } };
const sha = '1'.repeat(64);
const artifacts = ['script', 'sources', 'qa_report', 'subtitles', 'caption_timing', 'narration_audio', 'timeline', 'website_research'].map((role, i) => ({
  id: 'artifact-' + i, filename: role === 'website_research' ? '网站调研.json' : role + '.json', contentType: 'application/json', byteSize: 1, kind: 'report', runId: 'run-a', storageUrl: 'maxsocial-artifact://artifact-' + i,
  metadata: { production: { recipeId: remotionRecipeId, recipeVersion: '1.0.0', role, sha256: sha, dryRun: false } }
}));
const roles: string[] = [];
const tx = { projectRevision: { findUniqueOrThrow: async () => ({ id: 'revision-a', sourceIds: [], skillSelection: null, productionDigest: 'digest-a' }) },
  fileVersion: { findUnique: async () => null, create: async () => ({ id: 'version-' + roles.length }) },
  file: { upsert: async (input: { create: { outputRole: string } }) => { roles.push(input.create.outputRole); return { id: 'file-' + roles.length, headVersionId: null }; }, update: async () => undefined },
  storageObject: { upsert: async (input: { create: { sha256: string; byteSize: number } }) => ({ id: 'object-a', ...input.create }) }, fileReference: { create: async () => undefined }
} as unknown as Prisma.TransactionClient;
try {
  const path = managedArtifactPath('workspace-a', 'artifact-7'); await mkdir(dirname(path), { recursive: true });
  const bytes = JSON.stringify({ ...evidence, observations: [], actions: [] }); await writeFile(path, bytes);
  artifacts[7].metadata.production.sha256 = createHash('sha256').update(bytes).digest('hex');
  await importCreatorArtifacts(tx, task, artifacts, true);
  assert.deepEqual(roles, ['script', 'sources', 'qa_report', 'subtitles', 'caption_timing', 'narration_audio', 'timeline', 'website_research']);
  roles.length = 0;
  const checkpoint = structuredClone(artifacts); checkpoint[7].metadata.production.role = 'sources';
  await importCreatorArtifacts(tx, task, checkpoint, true);
  assert.equal(roles.at(-1), 'website_research', 'The first development checkpoint remains recoverable without replaying voice generation');
  const wrong = structuredClone(checkpoint); wrong[7].filename = 'other.json';
  await assert.rejects(importCreatorArtifacts(tx, task, wrong, true), /manifest/);
  await writeFile(path, JSON.stringify({ ...evidence, summary: 'Different unapproved research' }));
  await assert.rejects(importCreatorArtifacts(tx, task, artifacts, true), /locked evidence/);
  // Regression: float precision drift across Postgres jsonb round-trips and asset ordering must still match locked evidence
  const assetA = { path: 'research/assets/a.mp4', sha256: 'a'.repeat(64), url: 'https://kevinsay.top/', document: 'https://kevinsay.top/', title: 'A', description: 'A', capturedAt: '2026-12-03T00:00:00.000Z', method: 'browser_recording' as const, duration: 5.5, events: [{ at: 1.2, action: 'click' as const, label: 'Nav', target: { left: 0.3333333333333333, top: 0.1, width: 0.5, height: 0.5 } }] };
  const assetB = { path: 'research/assets/b.png', sha256: 'b'.repeat(64), url: 'https://kevinsay.top/', document: 'https://kevinsay.top/', title: 'B', description: 'B', capturedAt: '2026-12-03T00:00:00.000Z', method: 'browser_capture' as const };
  const floatEvidence = { ...evidence, assets: [assetB, assetA] };
  const floatSaved = { ...evidence, assets: [{ ...assetA, events: [{ ...assetA.events[0], target: { ...assetA.events[0].target, left: 0.3333333333334 } }] }, assetB], observations: [], actions: [] };
  const floatTask = { ...task, input: { remotionProduction: {}, websiteEvidence: floatEvidence } };
  const floatBytes = JSON.stringify(floatSaved);
  await writeFile(path, floatBytes);
  const floatArtifacts = structuredClone(artifacts);
  floatArtifacts[7].metadata.production.sha256 = createHash('sha256').update(floatBytes).digest('hex');
  roles.length = 0;
  await importCreatorArtifacts(tx, floatTask, floatArtifacts, true);
  assert.equal(roles.at(-1), 'website_research');
  console.log('Website research has a distinct required file role; recovery preserves roles and rejects mismatched evidence');
} finally { if (previous === undefined) delete process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR; else process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR = previous; await rm(root, { recursive: true, force: true }); }
