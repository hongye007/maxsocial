const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-topics-${id}@example.com`;
const password = 'MaxSocial123!';

async function expectRedirect(path, location) {
  const response = await fetch(`${webUrl}${path}`, { redirect: 'manual' });
  if (![307, 308].includes(response.status) || response.headers.get('location') !== location) {
    throw new Error(`${path} should redirect to ${location}, got ${response.status} ${response.headers.get('location')}`);
  }
}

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

await expectRedirect('/topics', '/discovery');
console.log('legacy /topics redirects to discovery');

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Topics Smoke',
    email,
    password,
    workspaceName: 'Web Topics Smoke Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const extractedDraft = await request(`/workspaces/${auth.workspaceId}/topics/extract-draft`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    rawInput:
      'Codex 对话：我在做 MaxSocial 选题评估工作台，希望讲清楚如何把 GitHub issue 和一次 AI 协作过程沉淀成内容项目。来源 https://github.com/infranic/maxsocial/issues/topic-workbench ，目标平台是抖音和 B 站。'
  })
});

if (
  !extractedDraft.title ||
  extractedDraft.sourceType !== 'github' ||
  extractedDraft.sourceUrl !== 'https://github.com/infranic/maxsocial/issues/topic-workbench' ||
  !extractedDraft.angle ||
  !extractedDraft.sourceNote ||
  !extractedDraft.targetPlatforms.includes('douyin') ||
  !extractedDraft.targetPlatforms.includes('bilibili') ||
  !extractedDraft.categorySuggestion
) {
  throw new Error('topic draft extraction did not return the expected structured draft');
}
console.log('extracted topic draft from one source note');

const manualTopic = await request('/topics', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    title: extractedDraft.title,
    angle: extractedDraft.angle,
    hook: 'A topic button should create a topic.',
    category: extractedDraft.categorySuggestion,
    sourceType: extractedDraft.sourceType,
    sourceUrl: extractedDraft.sourceUrl,
    sourceNote: extractedDraft.sourceNote,
    targetPlatforms: extractedDraft.targetPlatforms
  })
});

if (!manualTopic.id || manualTopic.title !== extractedDraft.title || manualTopic.category !== extractedDraft.categorySuggestion) {
  throw new Error('manual topic creation did not return the expected topic');
}
console.log('created manual topic through topics API');

const evaluatedTopic = await request(`/workspaces/${auth.workspaceId}/topics/${manualTopic.id}/evaluate`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: manualTopic.id,
    note: 'Evaluate this source for a short-video production workflow.'
  })
});

if (
  !evaluatedTopic.evaluation ||
  !evaluatedTopic.evaluation.value?.level ||
  !evaluatedTopic.evaluation.materialNeeds?.length ||
  !evaluatedTopic.evaluation.risks?.length ||
  !evaluatedTopic.evaluatedAt
) {
  throw new Error('topic evaluation did not return the expected structured result');
}
console.log('evaluated manual topic through topics API');

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'x',
    title: 'A compact launch thread with a strong operational angle',
    content: 'The example turns product planning into a repeatable weekly publishing loop.',
    hook: 'Your content system should start before you write.',
    category: 'Launch Operations',
    tags: ['web', 'topics']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'MVP content workflow',
    inspirationItemIds: [inspiration.id],
    selectedChannelIds: []
  })
});

const topic = await request('/topics/from-candidate', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    candidateId: run.topicCandidates[0].id
  })
});

const topics = await request(`/workspaces/${auth.workspaceId}/topics`, { headers });
if (!topics.some((item) => item.id === manualTopic.id) || !topics.some((item) => item.id === topic.id)) {
  throw new Error('topic list did not include created manual and candidate topics');
}
const listedManualTopic = topics.find((item) => item.id === manualTopic.id);
if (!listedManualTopic?.evaluation?.value?.level || !listedManualTopic.evaluatedAt) {
  throw new Error('topic list did not include the evaluated topic state');
}
console.log('listed topic created from candidate');

const project = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: topic.angle
  })
});

if (!project.id || project.topicId !== topic.id) {
  throw new Error('content project was not created from topic');
}
console.log('created project from topic');

const projects = await request(`/workspaces/${auth.workspaceId}/content-projects`, { headers });
if (!projects.some((item) => item.id === project.id && item.topicId === topic.id)) {
  throw new Error('project list did not include created project');
}

console.log('topics API contract supports web project handoff flow');
console.log('\nWeb topics smoke passed.');
