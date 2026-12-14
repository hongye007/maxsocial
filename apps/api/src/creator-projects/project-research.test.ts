import assert from 'node:assert/strict';
import type { Prisma } from '@maxsocial/db';
import { websiteResearchSkill, type ProjectResearchResult } from '@maxsocial/shared';
import { saveProjectResearch } from './project-research.js';

const url = 'https://product.example.com/';
const task = { id: 'research-a', workspaceId: 'workspace-a', projectId: 'project-a', conversationId: 'conversation-a',
  input: { baseRevisionId: 'revision-a', projectVideoResearch: { actorUserId: 'editor-a', urls: [], websiteUrls: [url], websiteSkill: websiteResearchSkill } } };
const research: ProjectResearchResult = { sources: [{ requestedUrl: url, url, title: 'Official product', content: 'Official evidence about the public product and its real capabilities.',
  method: 'browser', capturedAt: new Date().toISOString() }], missing: [], website: { workspaceId: task.workspaceId, taskId: task.id,
  skill: { id: websiteResearchSkill.id, version: websiteResearchSkill.version, sha256: websiteResearchSkill.sha256 }, summary: 'Observed product', facts: [], assets: [], gaps: [] } };
async function attemptedLock(value: ProjectResearchResult) {
  let attempted = false;
  const tx = { contentProject: { updateMany: async (input: { where: { id: string; workspaceId: string; headRevisionId: string; stageMetadata: { equals: string } } }) => {
    attempted = true;
    assert.equal(input.where.id, task.projectId); assert.equal(input.where.workspaceId, task.workspaceId);
    assert.equal(input.where.headRevisionId, 'revision-a'); assert.equal(input.where.stageMetadata.equals, task.conversationId);
    return { count: 0 }; // Stale revision: never write evidence into a newer conversation.
  } } } as unknown as Prisma.TransactionClient;
  await saveProjectResearch(tx, task, value);
  return attempted;
}
assert.equal(await attemptedLock(research), true);
assert.equal(await attemptedLock({ ...research, website: undefined }), false);
assert.equal(await attemptedLock({ ...research, website: { ...research.website!, workspaceId: 'other-workspace' } }), false);
assert.equal(await attemptedLock({ ...research, website: { ...research.website!, taskId: 'other-task' } }), false);
assert.equal(await attemptedLock({ ...research, sources: [{ ...research.sources[0], url: 'https://other.example.com/' }] }), false);
assert.equal(await attemptedLock({ ...research, sources: [{ ...research.sources[0], requestedUrl: 'https://unrequested.example.com/' }] }), false);
console.log('Website evidence requires locked Skill, matching task/workspace, requested origin and current revision');
