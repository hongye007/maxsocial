const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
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

const owner = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Content Rhythm Owner',
    email: `content-rhythm-${id}@example.com`,
    password,
    workspaceName: 'Content Rhythm Workspace'
  })
});
const outsider = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Content Rhythm Outsider',
    email: `content-rhythm-outsider-${id}@example.com`,
    password,
    workspaceName: 'Content Rhythm Outsider Workspace'
  })
});
const headers = { authorization: `Bearer ${owner.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };

const strategy = await request('/content-strategies/upsert', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    name: 'AI 产品内容策略',
    positioning: '用真实产品实践解释 AI 工具和工作流',
    audience: '希望提高内容生产效率的独立创作者与小团队',
    audiencePromise: '每周获得可执行的 AI 内容运营方法',
    contentPillars: ['产品拆解', '工作流实践', '失败复盘'],
    corePoints: ['AI 应服务于稳定内容系统', '真实经验比通用答案更有价值'],
    voice: '清晰、具体、克制',
    visualStyle: '高对比信息图与真实产品截图',
    growthStage: 'exploring',
    targetCadencePerWeek: 3,
    inventoryBufferDays: 14,
    contentMix: { reach: 40, trust: 30, identity: 30 }
  })
});
if (strategy.scopeKey !== 'workspace' || strategy.contentMix.reach !== 40) {
  throw new Error('workspace content strategy was not persisted');
}

await expectStatus('/content-strategies/upsert', 400, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    name: 'Invalid mix',
    positioning: 'Invalid mix test',
    audience: 'Test audience',
    audiencePromise: 'Test promise',
    contentPillars: ['Test'],
    voice: 'Test',
    contentMix: { reach: 50, trust: 30, identity: 30 }
  })
});

await expectStatus(`/workspaces/${owner.workspaceId}/content-strategies`, 403, {
  headers: outsiderHeaders
});

const series = await request('/content-series', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    strategyId: strategy.id,
    name: 'AI 内容系统实战',
    description: '从策略、生产到发布复盘的连续案例。',
    defaultGoal: 'trust',
    cadence: '每周一篇',
    tags: ['AI', '内容系统']
  })
});
if (series.strategyId !== strategy.id || series.status !== 'active') {
  throw new Error('content series was not linked to strategy');
}

const plan = await request('/content-plans/generate', {
  method: 'POST',
  headers,
  body: JSON.stringify({ workspaceId: owner.workspaceId, strategyId: strategy.id })
});
if (plan.status !== 'draft' || plan.items.length !== 6) {
  throw new Error('two-week content plan did not use the configured cadence');
}
const plannedGoalTotal = plan.items.reduce(
  (counts, item) => ({ ...counts, [item.goal]: counts[item.goal] + 1 }),
  { reach: 0, trust: 0, identity: 0 }
);
if (plannedGoalTotal.reach !== 2 || plannedGoalTotal.trust !== 2 || plannedGoalTotal.identity !== 2) {
  throw new Error(`content plan mix allocation was unexpected: ${JSON.stringify(plannedGoalTotal)}`);
}

const confirmation = await request(`/content-plans/${plan.id}/confirm`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ workspaceId: owner.workspaceId })
});
if (confirmation.createdProjects.length !== 6 || confirmation.plan.status !== 'confirmed') {
  throw new Error('content plan confirmation did not create the planned works');
}
if (!confirmation.plan.items.every((item) => item.status === 'created' && item.projectId)) {
  throw new Error('confirmed plan items were not linked to projects');
}

const updatedProject = await request(
  `/content-projects/${confirmation.createdProjects[0].id}/operations`,
  {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      contentGoal: 'identity',
      seriesId: series.id,
      contentHypothesis: '持续表达核心判断可以强化账号标签。'
    })
  }
);
if (updatedProject.contentGoal !== 'identity' || updatedProject.series?.id !== series.id) {
  throw new Error('work content operations fields were not updated');
}

await expectStatus(`/content-projects/${confirmation.createdProjects[1].id}/seriesize`, 400, {
  method: 'POST',
  headers,
  body: JSON.stringify({ workspaceId: owner.workspaceId })
});
await expectStatus(`/content-projects/${confirmation.createdProjects[1].id}/seriesize`, 403, {
  method: 'POST',
  headers: outsiderHeaders,
  body: JSON.stringify({ workspaceId: owner.workspaceId })
});

const inventory = await request(`/workspaces/${owner.workspaceId}/content-inventory`, { headers });
if (inventory.totalWorks !== 6 || inventory.stageCounts.planning !== 6) {
  throw new Error('content inventory did not summarize planned works');
}
if (inventory.strategy.id !== strategy.id || inventory.inventory.targetBufferDays !== 14) {
  throw new Error('content inventory did not use workspace strategy targets');
}

const auditEvents = await request(`/workspaces/${owner.workspaceId}/audit-events`, { headers });
for (const action of [
  'content_strategy.upserted',
  'content_series.created',
  'content_plan.generated',
  'content_plan.confirmed',
  'content_project.operations_updated'
]) {
  if (!auditEvents.some((event) => event.action === action)) {
    throw new Error(`missing content rhythm audit event: ${action}`);
  }
}

console.log('content strategy, series, two-week plan, confirmation, inventory, seriesization gates, RBAC and audit: ok');
console.log('\nContent rhythm smoke passed.');
