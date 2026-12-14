const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `recommendation-smoke-${id}@example.com`;
const password = 'MaxSocial123!';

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

async function expectStatus(path, expectedStatus, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });

  if (response.status !== expectedStatus) {
    const text = await response.text();
    throw new Error(`${path} expected ${expectedStatus}, got ${response.status}: ${text}`);
  }
}

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Recommendation Smoke User',
    email,
    password,
    workspaceName: 'Recommendation Smoke Workspace'
  })
});

const outsider = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Recommendation Smoke Outsider',
    email: `recommendation-outsider-${id}@example.com`,
    password,
    workspaceName: 'Recommendation Outsider Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };
const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'url',
    sourceUrl: 'https://example.com/founder-content-system',
    platform: 'xiaohongshu',
    title: 'A founder shares a simple weekly content system',
    content:
      'The post explains how to turn one customer conversation into five platform-native ideas.',
    hook: 'One conversation can become a full week of content.',
    category: 'Content Operations',
    topic: 'repurposing',
    tags: ['workflow', 'creator']
  })
});

if (!inspiration.id) {
  throw new Error('inspiration item was not created');
}
console.log('created inspiration item');

const inspirationWork = await request('/content-projects/from-inspiration', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    inspirationItemId: inspiration.id,
    contentGoal: 'reach'
  })
});

if (
  inspirationWork.provider !== 'inspiration_work_intake' ||
  inspirationWork.stage !== 'brief' ||
  inspirationWork.topic.sourceType !== 'trend_radar' ||
  inspirationWork.topic.sourceUrl !== inspiration.sourceUrl ||
  !inspirationWork.topic.targetPlatforms.includes('xiaohongshu') ||
  inspirationWork.project.contentGoal !== 'reach' ||
  inspirationWork.project.currentStage !== 'brief' ||
  inspirationWork.project.stageMetadata?.inspirationItemId !== inspiration.id
) {
  throw new Error('inspiration intake did not create a source-linked work');
}

await expectStatus('/content-projects/from-inspiration', 403, {
  method: 'POST',
  headers: outsiderHeaders,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    inspirationItemId: inspiration.id
  })
});

console.log('created source-linked work from inspiration and enforced workspace access');

const monitor = await request('/content-source-monitors', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    name: 'Creator workflow source watch',
    kind: 'url',
    sourceUrl: 'https://example.com/creator-workflow',
    query: 'creator workflow',
    platform: 'x'
  })
});

if (
  monitor.status !== 'enabled' ||
  monitor.kind !== 'url' ||
  monitor.sourceUrl !== 'https://example.com/creator-workflow'
) {
  throw new Error('content source monitor was not created with controlled setup');
}

const monitorRun = await request(`/workspaces/${auth.workspaceId}/content-source-monitors/${monitor.id}/run`, {
  method: 'POST',
  headers
});

if (
  monitorRun.provider !== 'content_source_monitor_run' ||
  monitorRun.mode !== 'manual_run_once' ||
  monitorRun.monitor.runCount !== 1 ||
  monitorRun.inspirationItem.sourceType !== 'url' ||
  monitorRun.inspirationItem.sourceUrl !== 'https://example.com/creator-workflow' ||
  !monitorRun.guardrails.some((item) => item.includes('did not run recommendations automatically'))
) {
  throw new Error('content source monitor run did not create a guarded inspiration item');
}

const pausedMonitor = await request(`/workspaces/${auth.workspaceId}/content-source-monitors/${monitor.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ status: 'paused' })
});

if (pausedMonitor.status !== 'paused') {
  throw new Error('content source monitor pause was not persisted');
}

await expectStatus(`/workspaces/${auth.workspaceId}/content-source-monitors/${monitor.id}/run`, 400, {
  method: 'POST',
  headers
});

const monitors = await request(`/workspaces/${auth.workspaceId}/content-source-monitors`, { headers });
if (
  !monitors.some(
    (item) =>
      item.id === monitor.id &&
      item.status === 'paused' &&
      item.lastInspirationItemId === monitorRun.inspirationItem.id
  )
) {
  throw new Error('content source monitor list did not include run state');
}

await expectStatus(`/workspaces/${auth.workspaceId}/content-source-monitors`, 403, {
  headers: outsiderHeaders
});
await expectStatus(`/workspaces/${auth.workspaceId}/content-source-monitors/${monitor.id}`, 403, {
  method: 'PATCH',
  headers: outsiderHeaders,
  body: JSON.stringify({ status: 'enabled' })
});

console.log('created, ran, paused, and permission-checked content source monitor');

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'creator content planning',
    inspirationItemIds: [inspiration.id, monitorRun.inspirationItem.id],
    selectedChannelIds: []
  })
});

if (run.status !== 'completed' || run.topicCandidates.length < 1) {
  throw new Error('recommendation run did not complete with candidates');
}
console.log('recommendation produced candidates');

const candidate = run.topicCandidates[0];
const topic = await request('/topics/from-candidate', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    candidateId: candidate.id
  })
});

if (!topic.id || topic.title !== candidate.title) {
  throw new Error('topic was not created from candidate');
}
console.log('created topic from candidate');

const topics = await request(`/workspaces/${auth.workspaceId}/topics`, { headers });
if (!topics.some((item) => item.id === topic.id)) {
  throw new Error('topic list did not include created topic');
}
console.log('listed created topic');

const project = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    title: candidate.title,
    brief: candidate.angle
  })
});

if (!project.id || project.topicId !== topic.id || project.title !== candidate.title) {
  throw new Error('content project was not created from recommendation topic');
}
console.log('created content project from recommendation topic');

const projects = await request(`/workspaces/${auth.workspaceId}/content-projects`, { headers });
if (!projects.some((item) => item.id === project.id)) {
  throw new Error('project list did not include recommendation project');
}
console.log('listed recommendation project');

console.log('\nM5 recommendation smoke passed.');
