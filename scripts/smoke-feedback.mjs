// Hermetic smoke for the data-review loop: release evidence -> metric observations -> immutable review
// (with a human override) -> proposals (default strategy when none exists) -> explicit confirmation.
// Runs against an already running API (API_URL, default http://localhost:4000) with fresh users only.
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const id = Date.now();
const password = 'MaxSocial123!';

async function call(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, { ...options, headers: { 'content-type': 'application/json', ...(options.headers ?? {}) } });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
}
async function request(path, options) {
  const result = await call(path, options);
  if (result.status >= 400) throw new Error(`${path} returned ${result.status}: ${result.text}`);
  return result.body;
}
async function expectStatus(path, status, options) {
  const result = await call(path, options);
  if (result.status !== status) throw new Error(`${path} expected ${status}, got ${result.status}: ${result.text}`);
  return result.body;
}
const post = (body, headers) => ({ method: 'POST', headers, body: JSON.stringify(body) });
const assert = (condition, message) => { if (!condition) throw new Error(message); };

const auth = await request('/auth/register', post({ name: 'Feedback Smoke', email: `feedback-smoke-${id}@example.com`, password, workspaceName: 'Feedback Smoke Workspace' }));
const outsider = await request('/auth/register', post({ name: 'Feedback Outsider', email: `feedback-outsider-${id}@example.com`, password, workspaceName: 'Feedback Outsider Workspace' }));
const headers = { authorization: `Bearer ${auth.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };
const workspaceId = auth.workspaceId;

// Release evidence: one published, tracked post.
const channel = await request('/channels', post({ workspaceId, platform: 'telegram', accountName: 'Feedback Smoke Telegram', accountHandle: '@feedback_smoke', connectionMode: 'manual', publishingMode: 'manual_package' }, headers));
const inspiration = await request('/inspiration-items', post({ workspaceId, sourceType: 'manual', platform: 'telegram', title: 'Weekly review ritual', content: 'Teams that review published results weekly pick better follow-ups.', hook: 'Review first, then plan.', category: 'Operations', tags: ['review'] }, headers));
const run = await request('/recommendation-runs', post({ workspaceId, query: 'review loop', inspirationItemIds: [inspiration.id], selectedChannelIds: [channel.id] }, headers));
const topic = await request('/topics/from-candidate', post({ workspaceId, candidateId: run.topicCandidates[0].id }, headers));
const project = await request('/content-projects', post({ workspaceId, topicId: topic.id, brief: 'Feedback smoke release.' }, headers));
const generated = await request('/content-projects/generate-variants', post({ workspaceId, projectId: project.id, platforms: ['telegram'] }, headers));
const variantIds = generated.variants.map((variant) => variant.id);
await request('/content-validations', post({ workspaceId, variantIds }, headers));
for (const variantId of variantIds) for (const status of ['ready_for_review', 'approved']) await request('/content-variant-review', post({ workspaceId, variantId, status }, headers));
const publishPackage = await request('/publish-packages', post({ workspaceId, projectId: project.id, variantIds }, headers));
assert(publishPackage.status === 'ready', `package should be ready, got ${publishPackage.status}`);
const job = await request('/publish-jobs', post({ workspaceId, publishPackageId: publishPackage.id, channelId: channel.id, runImmediately: true }, headers));
assert(job.status === 'published', `job should publish, got ${job.status}`);
await request(`/workspaces/${workspaceId}/publish-jobs/${job.id}`, { method: 'PATCH', headers, body: JSON.stringify({ releaseUrl: `https://maxsocial.local/releases/${job.id}`, externalId: `feedback-${job.id.slice(0, 8)}` }) });
console.log('published and tracked a release');

// Observation time must be plausible: never in the future, never before publication.
const metricPath = `/workspaces/${workspaceId}/publish-jobs/${job.id}/metrics`;
const metric = (extra) => ({ workspaceId, publishJobId: job.id, impressions: 1000, engagements: 90, source: 'manual', ...extra });
await expectStatus(metricPath, 400, post(metric({ snapshotAt: new Date(Date.now() + 3600000).toISOString() }), headers));
await expectStatus(metricPath, 400, post(metric({ snapshotAt: new Date(Date.parse(job.publishedAt) - 3600000).toISOString() }), headers));
await expectStatus(metricPath, 403, post(metric({}), outsiderHeaders));
const first = await request(metricPath, post(metric({ note: 'feedback smoke' }), headers));
assert(first.impressions === 1000, 'metric snapshot was not saved');
const listed = await request(`/workspaces/${workspaceId}/publish-metrics`, { headers });
const summary = await request(`/workspaces/${workspaceId}/publish-metrics/summary`, { headers });
assert(listed.some((item) => item.id === first.id), 'metric list must include the new observation');
assert(summary.trackedJobCount === 1 && summary.totals.impressions === 1000, 'summary must use one latest observation per job');
console.log('validated observation time and recorded a metric');

// Candidates: complete release + metric -> amplify (9% >= 8%).
const windowStart = new Date(Date.now() - 7 * 86400000).toISOString();
const windowEnd = new Date(Date.now() + 60000).toISOString();
const query = `windowStart=${encodeURIComponent(windowStart)}&windowEnd=${encodeURIComponent(windowEnd)}`;
await expectStatus(`/workspaces/${workspaceId}/feedback-candidates?${query}`, 403, { headers: outsiderHeaders });
const candidates = await request(`/workspaces/${workspaceId}/feedback-candidates?${query}`, { headers });
const candidate = candidates.candidates.find((item) => item.projectId === project.id);
assert(candidate && candidate.evidence.action === 'amplify', `expected amplify candidate, got ${candidate?.evidence.action}`);

// Stale evidence: a newer observation after preview must block the save.
await request(metricPath, post(metric({ impressions: 1100, engagements: 95 }), headers));
const decision = { projectId: project.id, evidenceDigest: candidate.evidenceDigest, action: 'stabilize', rationale: 'Smoke override: keep the structure before amplifying.' };
const reviewInput = { confirmation: 'SAVE_FEEDBACK_REVIEW', windowStart, windowEnd, note: 'Feedback smoke review.', decisions: [decision] };
await expectStatus(`/workspaces/${workspaceId}/feedback-reviews`, 409, post({ ...reviewInput, requestKey: `stale-${id}` }, headers));
const fresh = (await request(`/workspaces/${workspaceId}/feedback-candidates?${query}`, { headers })).candidates.find((item) => item.projectId === project.id);
const saveInput = { ...reviewInput, requestKey: `review-${id}`, decisions: [{ ...decision, evidenceDigest: fresh.evidenceDigest }] };
const review = await request(`/workspaces/${workspaceId}/feedback-reviews`, post(saveInput, headers));
const again = await request(`/workspaces/${workspaceId}/feedback-reviews`, post(saveInput, headers));
assert(again.id === review.id, 'same request key must return the same review');
const saved = review.decisions[0];
assert(saved.recommendedAction === 'amplify' && saved.action === 'stabilize', 'review must keep both the rule suggestion and the human override');
console.log('blocked a stale save, then saved an immutable review with an override');

// Proposals without a strategy: an audited default strategy is created; nothing becomes a work yet.
const strategiesBefore = await request(`/workspaces/${workspaceId}/content-strategies`, { headers });
assert(strategiesBefore.length === 0, 'fresh workspace should start without a strategy');
const plan = await request(`/workspaces/${workspaceId}/feedback-reviews/${review.id}/proposals`, post({ requestKey: `proposal-${id}`, items: [{ decisionId: saved.id, kind: 'topic' }] }, headers));
assert(plan.items.length === 1 && plan.items[0].status === 'proposed' && !plan.items[0].projectId, 'proposal must not create a work before confirmation');
const audit = await request(`/workspaces/${workspaceId}/audit-events`, { headers });
assert(audit.some((event) => event.action === 'content_strategy.default_created'), 'default strategy creation must be audited');
assert(audit.some((event) => event.action === 'feedback_proposal.created'), 'proposal creation must be audited');
console.log('created proposals with an audited default strategy');

// Explicit confirmation creates the work and keeps the review lineage.
const confirmed = await request(`/content-plans/${plan.id}/confirm`, post({ workspaceId, itemIds: [plan.items[0].id] }, headers));
assert(confirmed.createdProjects.length === 1, 'confirmation should create exactly one work');
const reviews = await request(`/workspaces/${workspaceId}/feedback-reviews`, { headers });
const reloaded = reviews.find((item) => item.id === review.id);
assert(reloaded?.plans[0]?.items[0]?.projectId, 'review should list the confirmed plan item with its work');
console.log('confirmed the proposal into a work with review lineage');

const page = await fetch(`${webUrl}/analytics`);
assert(page.ok, `/analytics returned ${page.status}`);
console.log('feedback smoke passed');
