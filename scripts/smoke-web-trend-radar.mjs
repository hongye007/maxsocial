const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-trend-radar-${id}@example.com`;
const password = 'MaxSocial123!';

async function expectPage(path, expectedText) {
  const response = await fetch(`${webUrl}${path}`);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}`);
  }

  if (!text.includes(expectedText)) {
    throw new Error(`${path} did not render expected text: ${expectedText}`);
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

await expectPage('/trend-radar', '</html>');
console.log('trend radar route responded');

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Trend Radar Smoke',
    email,
    password,
    workspaceName: 'Web Trend Radar Smoke Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };

const socialTrending = await request(`/workspaces/${auth.workspaceId}/social-trending?page=1&pageSize=5`, { headers });
if (
  !Array.isArray(socialTrending.items) ||
  socialTrending.items.length < 1 ||
  socialTrending.source?.id !== 'tl1' ||
  socialTrending.stats.total < 1
) {
  throw new Error('social trending did not return ranked posts, source status and aggregate metrics');
}

const rankedPost = socialTrending.items[0];
const socialImportBody = {
  workspaceId: auth.workspaceId,
  tweetId: rankedPost.tweetId,
  authorHandle: rankedPost.authorHandle,
  displayName: rankedPost.displayName,
  sourceUrl: rankedPost.url,
  content: rankedPost.content,
  status: rankedPost.status,
  viewsPerMin: rankedPost.viewsPerMin,
  publishTime: rankedPost.publishTime,
  followersCount: rankedPost.followersCount,
  viewCount: rankedPost.currentStats.viewCount,
  likeCount: rankedPost.currentStats.likeCount,
  retweetCount: rankedPost.currentStats.retweetCount,
  replyCount: rankedPost.currentStats.replyCount,
  snapshotCount: rankedPost.snapshotCount,
  hotCount: rankedPost.hotCount,
  lastCheckTime: rankedPost.lastCheckTime
};
const socialImport = await request('/social-trending/import', {
  method: 'POST',
  headers,
  body: JSON.stringify(socialImportBody)
});
const duplicateSocialImport = await request('/social-trending/import', {
  method: 'POST',
  headers,
  body: JSON.stringify(socialImportBody)
});
if (
  !socialImport.created ||
  duplicateSocialImport.created ||
  duplicateSocialImport.inspirationItem.id !== socialImport.inspirationItem.id ||
  socialImport.inspirationItem.metricsSnapshot?.source !== 'tl1'
) {
  throw new Error('social trending import did not persist metrics or deduplicate by post URL');
}
console.log('social trending returned ranked posts and imported one inspiration with deduplication');

const filteredSocialTrending = await request(
  `/workspaces/${auth.workspaceId}/social-trending?page=1&pageSize=5&maxFollowers=100000&minHotCount=2`,
  { headers }
);
if (
  filteredSocialTrending.query.maxFollowers !== 100000 ||
  filteredSocialTrending.query.minHotCount !== 2 ||
  filteredSocialTrending.items.some((item) => item.followersCount > 100000 || item.hotCount < 2)
) {
  throw new Error('social trending filters were not enforced by the source contract');
}

const githubTrending = await request(`/workspaces/${auth.workspaceId}/github-trending?period=daily`, { headers });
if (
  !Array.isArray(githubTrending.items) ||
  githubTrending.items.length < 1 ||
  !githubTrending.sources.some((source) => source.id === 'github') ||
  !githubTrending.sources.some((source) => source.id === 'tl1')
) {
  throw new Error('GitHub Trending did not return ranked projects and source status');
}

const rankedRepository = githubTrending.items[0];
const githubImportBody = {
  workspaceId: auth.workspaceId,
  owner: rankedRepository.owner,
  name: rankedRepository.name,
  url: rankedRepository.url,
  description: rankedRepository.description,
  language: rankedRepository.language,
  starsPeriod: rankedRepository.starsPeriod,
  totalStars: rankedRepository.totalStars,
  period: 'daily',
  date: rankedRepository.date,
  mainFunction: rankedRepository.mainFunction,
  techFeatures: rankedRepository.techFeatures,
  useCases: rankedRepository.useCases,
  isAi: rankedRepository.isAi,
  sources: rankedRepository.sources
};
const githubImport = await request('/github-trending/import', {
  method: 'POST',
  headers,
  body: JSON.stringify(githubImportBody)
});
const duplicateGithubImport = await request('/github-trending/import', {
  method: 'POST',
  headers,
  body: JSON.stringify(githubImportBody)
});

if (
  !githubImport.created ||
  duplicateGithubImport.created ||
  duplicateGithubImport.inspirationItem.id !== githubImport.inspirationItem.id ||
  githubImport.inspirationItem.metricsSnapshot?.period !== 'daily'
) {
  throw new Error('GitHub Trending inspiration import did not persist metrics or deduplicate by repository URL');
}
console.log('GitHub Trending returned ranked projects and imported one inspiration with deduplication');

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'xiaohongshu',
    title: 'A founder shares a simple weekly content system',
    content:
      'The post explains how to turn one customer conversation into five platform-native ideas.',
    hook: 'One conversation can become a full week of content.',
    category: 'Content Operations',
    topic: 'repurposing',
    tags: ['web', 'trend-radar']
  })
});

if (!inspiration.id) {
  throw new Error('inspiration item was not created');
}
console.log('created inspiration item');

const inspirationItems = await request(`/workspaces/${auth.workspaceId}/inspiration-items`, { headers });
if (
  !inspirationItems.some((item) => item.id === inspiration.id) ||
  !inspirationItems.some((item) => item.id === socialImport.inspirationItem.id) ||
  !inspirationItems.some((item) => item.id === githubImport.inspirationItem.id)
) {
  throw new Error('workspace inspiration list did not include manual, social trend and GitHub Trending items');
}

const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });
if (
  !auditEvents.some((event) => event.action === 'social_trending.imported') ||
  !auditEvents.some((event) => event.action === 'github_trending.imported')
) {
  throw new Error('trend imports did not create social and GitHub audit events');
}

const monitor = await request('/content-source-monitors', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    name: 'Web trend source monitor',
    kind: 'keyword',
    query: 'creator content systems',
    platform: 'x'
  })
});

const monitorRun = await request(`/workspaces/${auth.workspaceId}/content-source-monitors/${monitor.id}/run`, {
  method: 'POST',
  headers
});

const monitors = await request(`/workspaces/${auth.workspaceId}/content-source-monitors`, { headers });
if (
  monitorRun.monitor.runCount !== 1 ||
  !monitorRun.inspirationItem.id ||
  !monitors.some((item) => item.id === monitor.id && item.lastInspirationItemId === monitorRun.inspirationItem.id)
) {
  throw new Error('web trend radar dependency did not expose source monitor run state');
}

console.log('created source monitor and imported reviewable inspiration');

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

const topic = await request('/topics/from-candidate', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    candidateId: run.topicCandidates[0].id
  })
});

if (!topic.id || topic.title !== run.topicCandidates[0].title) {
  throw new Error('topic was not created from candidate');
}
console.log('created topic from candidate');

const topics = await request(`/workspaces/${auth.workspaceId}/topics`, { headers });
if (!topics.some((item) => item.id === topic.id)) {
  throw new Error('topic list did not include created topic');
}

const feedbackRun = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'weekly review follow-up',
    inspirationItemIds: [inspiration.id],
    selectedChannelIds: [],
    feedbackSeed: {
      source: 'weekly_review',
      summary: 'The last publishing review showed creator workflow topics deserve a follow-up.',
      actions: ['Turn the best workflow topic into a sharper follow-up recommendation.'],
      topicIds: [topic.id]
    }
  })
});

if (
  feedbackRun.status !== 'completed' ||
  feedbackRun.input?.feedbackSeed?.source !== 'weekly_review' ||
  !feedbackRun.topicCandidates.some((candidate) => candidate.angle.includes('weekly review feedback'))
) {
  throw new Error('feedback-seeded recommendation run did not preserve weekly review source for Trend Radar');
}

console.log('recommendation run preserved weekly review feedback source');

console.log('trend radar API contract supports web topic creation flow');
console.log('\nWeb trend radar smoke passed.');
