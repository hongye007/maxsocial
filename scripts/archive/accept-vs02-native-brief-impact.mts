import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const { API_URL: api, VS02_FIXTURE_DIR: fixture, VS02_EVIDENCE_DIR: evidence } = process.env;
assert.ok(api && fixture && evidence && new URL(api).hostname === '127.0.0.1');
const session = JSON.parse(await readFile(fixture + '/stage2-session.json', 'utf8'));
const { results } = JSON.parse(await readFile(evidence + '/result.json', 'utf8'));
assert.equal(results.length, 4);
for (const { projectId, taskId, preset } of results) {
  const root = api + '/workspaces/' + session.workspaceId + '/content-projects/' + projectId;
  async function request(path: string, body?: unknown) {
    const response = await fetch(root + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
      body: body ? JSON.stringify(body) : undefined
    });
    assert.equal(response.status, body ? 201 : 200, await response.clone().text());
    return response.json();
  }
  const before = await request('/context');
  const { project } = before;
  const topic = project.headRevision.brief.topic + ' · 影响验收';
  const revision = await request('/revisions', {
    baseRevisionId: project.headRevisionId, expectedGeneration: project.generation,
    brief: { ...project.headRevision.brief, topic }, sourceIds: project.headRevision.sourceIds,
    reason: 'Verify shared native production impact'
  });
  const after = await request('/context');
  const impact = after.nativeBriefImpact;
  assert.equal(impact.taskId, taskId);
  assert.equal(impact.currentRevisionId, revision.revisionId);
  assert.equal(impact.changes.find(change => change.field === 'topic').after, topic);
  assert.equal(impact.reviewMaterials, true);
  assert.equal(impact.reviewNarration, true);
  const producedFiles = context => context.files.filter(file => file.version.taskId === taskId);
  assert.ok(producedFiles(before).length);
  assert.deepEqual(producedFiles(after), producedFiles(before));
  assert.equal(after.project.confirmedRevisionId, before.project.confirmedRevisionId);
  console.log('PASS', preset, impact.previousRevisionId, revision.revisionId);
}
