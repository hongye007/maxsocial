const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `agent-profiles-${id}@example.com`;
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

async function expectFailure(path, options, expectedStatus) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });

  const text = await response.text();
  if (response.status !== expectedStatus) {
    throw new Error(`${path} expected ${expectedStatus}, got ${response.status}: ${text}`);
  }
}

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Agent Profile Smoke',
    email,
    password,
    workspaceName: 'Agent Profile Smoke Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };

const options = await request(`/workspaces/${auth.workspaceId}/agent-profile-options`, { headers });
if (
  options.systemProfiles.length !== 0 ||
  options.customProfiles.length !== 0
) {
  throw new Error('agent profile options should not include built-in system presets');
}
console.log('listed empty agent profile options without built-in presets');

const providerOptions = await request(`/workspaces/${auth.workspaceId}/agent-provider-options`, { headers });
if (
  providerOptions.provider !== 'agent_provider_options' ||
  providerOptions.defaultProviderId !== 'local_cli_agent' ||
  !providerOptions.providers.some((provider) => provider.providerId === 'local_cli_agent') ||
  !providerOptions.providers.some((provider) => provider.providerId === 'codex_cli') ||
  !providerOptions.providers.every((provider) => !('fixedArgs' in provider))
) {
  throw new Error('agent provider options did not expose the expected safe provider list');
}
console.log('listed safe agent provider options');

const created = await request('/agent-profiles', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    name: '增长内容负责人',
    role: '增长内容智能体',
    roleTags: ['增长', '内容'],
    description: '你是增长内容负责人，负责把运营目标转成可执行内容项目，只输出可执行内容方案。',
    skills: '选题 / 脚本 / 发布准备',
    skillTags: ['选题', '脚本', '发布'],
    agentProvider: 'codex_cli',
    providerLabel: 'Codex CLI',
    model: 'provider-default',
    runtimePreference: 'local_cli_agent',
    expectedOutput: '结论、建议、下一步',
    metadata: { source: 'smoke-agent-profiles' }
  })
});

if (
  !created.id ||
  created.status !== 'ready' ||
  created.name !== '增长内容负责人' ||
  'persona' in created
) {
  throw new Error('custom agent profile was not created correctly');
}
console.log('created custom agent profile');

const updated = await request(`/workspaces/${auth.workspaceId}/agent-profiles/${created.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    name: '增长主编',
    description: '你是增长主编，负责把运营目标收敛为可执行方案。',
    model: 'codex/default'
  })
});

if (
  updated.name !== '增长主编' ||
  updated.model !== 'codex/default' ||
  updated.description !== '你是增长主编，负责把运营目标收敛为可执行方案。' ||
  'persona' in updated
) {
  throw new Error('custom agent profile was not updated correctly');
}
console.log('updated custom agent profile');

const customConversation = await request(`/workspaces/${auth.workspaceId}/agent-conversations`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    agentId: created.id,
    title: 'Custom agent conversation'
  })
});

if (customConversation.agentId !== created.id) {
  throw new Error('custom agent could not create a conversation');
}
console.log('created conversation for custom agent');

const agentTask = await request('/agent-tasks', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    conversationId: customConversation.id,
    kind: 'local_cli_agent',
    input: {
      prompt: '给我一个增长选题。',
      instructions: '客户端不应覆盖服务端智能体设定。'
    }
  })
});

if (agentTask.input.instructions !== updated.description) {
  throw new Error('agent setup was not injected into the runtime task as server-owned instructions');
}
console.log('injected the unified agent setup into runtime task instructions');

const agentWork = await request('/content-projects/from-agent', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    agentId: created.id,
    conversationId: customConversation.id,
    title: 'Agent-created launch work',
    brief: 'Create a short social launch work from the agent conversation.',
    category: 'Agent Smoke',
    targetPlatforms: ['telegram', 'x']
  })
});

if (
  agentWork.provider !== 'agent_work_intake' ||
  agentWork.stage !== 'brief' ||
  agentWork.agentId !== created.id ||
  agentWork.project.title !== 'Agent-created launch work' ||
  agentWork.project.agentProfileId !== created.id ||
  agentWork.project.agentMode !== 'single_agent' ||
  agentWork.project.currentStage !== 'brief' ||
  agentWork.project.stageMetadata?.source !== 'agent_conversation' ||
  agentWork.topic.sourceType !== 'codex_thread'
) {
  throw new Error('agent work intake did not create the expected topic and content project');
}
const projects = await request(`/workspaces/${auth.workspaceId}/content-projects`, { headers });
if (!projects.some((project) => project.id === agentWork.project.id)) {
  throw new Error('agent-created work was not visible in content project list');
}
console.log('created work from agent conversation');

const productionRuntime = await request('/agent-runtimes', {
  method: 'POST', headers,
  body: JSON.stringify({ workspaceId: auth.workspaceId, name: 'Agent profile smoke production runtime', provider: 'local-mock', capabilities: ['voiceover'] })
});
await request('/runtime/heartbeat', {
  method: 'POST', headers: { authorization: `Bearer ${productionRuntime.token}` },
  body: JSON.stringify({ capabilities: ['voiceover', 'task_lease_v1'], providers: [{ providerId: 'doubao_voice', capabilities: ['voiceover'], configured: true, credentialMode: 'local_env', credentialEnv: 'DOUBAO_API_KEY', credentialAvailable: true, settingKeys: [] }] })
});

const mediaTask = await request('/content-project-media-tasks', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: agentWork.project.id,
    kind: 'voiceover',
    agentId: created.id,
    script: '你好，这是由作品创建的媒体任务。',
    output: 'audio',
    settings: {
      speaker: 'zh_male_liufei_uranus_bigtts'
    }
  })
});

if (
  mediaTask.provider !== 'content_project_media_task' ||
  mediaTask.stage !== 'voiceover' ||
  mediaTask.task.kind !== 'voiceover' ||
  mediaTask.task.projectId !== agentWork.project.id ||
  mediaTask.task.input.preferredProviderId !== 'doubao_voice'
) {
  throw new Error('project media task did not create the expected runtime task');
}
console.log('created media runtime task from work');

const workDetail = await request(
  `/workspaces/${auth.workspaceId}/content-projects/${agentWork.project.id}/work-detail`,
  { headers }
);

if (
  workDetail.provider !== 'work_detail' ||
  workDetail.work.id !== agentWork.project.id ||
  workDetail.work.agentProfileId !== created.id ||
  workDetail.work.agentMode !== 'single_agent' ||
  workDetail.work.currentStage !== 'assets' ||
  workDetail.linkedAgent.agentId !== created.id ||
  workDetail.currentStage !== 'assets' ||
  !workDetail.stageChecklist.some((stage) => stage.key === 'brief' && stage.completed === true) ||
  !workDetail.stageChecklist.some((stage) => stage.key === 'assets' && stage.status === 'active') ||
  !workDetail.mediaTasks.some((task) => task.id === mediaTask.task.id) ||
  workDetail.readiness.canCreateMediaTask !== true
) {
  throw new Error('work detail did not expose the expected agent, stage, and media-task summary');
}
console.log('loaded work detail closure summary');

const archived = await request(`/workspaces/${auth.workspaceId}/agent-profiles/${created.id}/archive`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    reason: 'smoke test archive'
  })
});

if (archived.status !== 'archived') {
  throw new Error('custom agent profile was not archived');
}
console.log('archived custom agent profile');

const afterArchive = await request(`/workspaces/${auth.workspaceId}/agent-profiles`, { headers });
if (afterArchive.some((profile) => profile.id === created.id)) {
  throw new Error('archived custom agent profile remained in active list');
}
console.log('archived agent hidden from active profile list');

await expectFailure(
  `/workspaces/${auth.workspaceId}/agent-conversations`,
  {
    method: 'POST',
    headers,
    body: JSON.stringify({
      agentId: 'chiefEditor',
      title: 'Removed system preset conversation'
    })
  },
  404
);
console.log('removed built-in preset rejected for new conversations');

await expectFailure(
  `/workspaces/${auth.workspaceId}/agent-conversations`,
  {
    method: 'POST',
    headers,
    body: JSON.stringify({
      agentId: created.id,
      title: 'Archived agent conversation'
    })
  },
  404
);
console.log('archived agent rejected for new conversations');

await expectFailure(
  `/workspaces/${auth.workspaceId}/agent-conversations`,
  {
    method: 'POST',
    headers,
    body: JSON.stringify({
      agentId: 'missing-agent-profile',
      title: 'Missing agent conversation'
    })
  },
  404
);
console.log('missing agent rejected for new conversations');

console.log('agent profile smoke passed');
