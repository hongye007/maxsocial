import assert from 'node:assert/strict';

import {
  buildAgentChatTaskInput,
  buildTaskResultDisplay,
  buildWorkDraftFromMessages,
  formatTaskStatusMessage,
  getAgentProviderPosture,
  getProviderOptionPosture,
  isQueuedTaskMessage,
  mergeConversationMessagesWithTasks,
  metaKeyForTaskStatus,
  shouldRefreshTaskMessage
} from './agent-chat-page';
import { normalizeMarkdownForChat } from '../../ui/patterns/markdown-message';
import type { AgentConversationMessageRecord, AgentTaskRecord } from '../../lib/api/client';
import type { AgentProfile } from './agent-chat-page';

const runningTask: AgentTaskRecord = {
  id: 'cmrc6a1xa0001w5tgmxv2t12m',
  workspaceId: 'workspace_1',
  projectId: null,
  conversationId: null,
  runtimeId: 'runtime_1',
  kind: 'local_cli_agent',
  status: 'running',
  input: {},
  result: null,
  failureReason: null,
  claimedAt: '2026-07-08T14:27:58.627Z',
  startedAt: '2026-07-08T14:27:58.627Z',
  completedAt: null,
  createdAt: '2026-07-08T14:27:54.047Z',
  updatedAt: '2026-07-08T14:27:58.627Z',
  artifacts: []
};

assert.equal(metaKeyForTaskStatus('running'), 'agents.message.meta.runtime');
assert.equal(metaKeyForTaskStatus('pending'), 'agents.message.meta.queued');

assert.equal(
  normalizeMarkdownForChat('2. **Agent** ok。3.**Skill** next'),
  '2. **Agent** ok。\n\n3. **Skill** next'
);

const runningMessage = formatTaskStatusMessage(runningTask, [], '2026-07-08T14:28:01.000Z');
assert.match(runningMessage, /\d{2}:\d{2}:\d{2}/);
assert.equal(runningMessage.includes('running') || runningMessage.includes('执行中'), true);

const persistedUserMessage: AgentConversationMessageRecord = {
  id: 'message_user_1',
  workspaceId: 'workspace_1',
  conversationId: 'conversation_1',
  taskId: runningTask.id,
  role: 'user',
  content: '开始执行吧',
  metadata: {},
  createdAt: runningTask.createdAt
};
const restoredMessages = mergeConversationMessagesWithTasks([persistedUserMessage], [
  { ...runningTask, conversationId: 'conversation_1' }
]);
assert.equal(restoredMessages.length, 2);
assert.equal(restoredMessages[0]?.author, 'user');
assert.equal(restoredMessages[1]?.author, 'agent');
assert.equal(restoredMessages[1]?.taskId, runningTask.id);
assert.equal(restoredMessages[1]?.taskStatus, 'running');
assert.equal(shouldRefreshTaskMessage(restoredMessages[1]!), true);
assert.equal(isQueuedTaskMessage(restoredMessages[1]!), false);
assert.equal(
  isQueuedTaskMessage({ author: 'agent', taskId: 'task_pending', taskStatus: 'pending' }),
  true
);

const testAgent: AgentProfile = {
  id: 'agent_editor_1',
  name: '主编',
  role: '选题和审核',
  roleTags: ['主编'],
  visibility: 'workspace',
  description: '负责选题方向',
  model: '默认（提供方）',
  skills: '选题策略 / 审核确认',
  skillTags: ['选题策略', '审核确认'],
  runtime: 'Codex',
  agentProvider: 'codex_cli',
  runtimePreference: 'local_cli_agent',
  output: '结论、建议、下一步',
  status: '可用',
  tone: 'success'
};

const taskInput = buildAgentChatTaskInput('agent_editor_1', testAgent, 'hi');
assert.deepEqual(taskInput, {
  prompt: 'hi',
  brief: 'hi',
  agentId: 'agent_editor_1',
  agentName: '主编',
  agentRole: '选题和审核',
  agentRoleTags: ['主编'],
  agentSkills: ['选题策略', '审核确认'],
  instructions: '负责选题方向',
  agentProvider: 'Codex',
  preferredProviderId: 'codex_cli',
  agentModel: '默认（提供方）',
  expectedOutput: '结论、建议、下一步',
  source: 'agent-chat'
});
assert.equal(taskInput.preferredProviderId, 'codex_cli');
assert.equal('providerId' in taskInput, false);

const providerOptions = {
  provider: 'agent_provider_options' as const,
  defaultProviderId: 'codex_cli',
  providers: [
    {
      providerId: 'codex_cli',
      label: 'Codex',
      capability: 'local_cli_agent',
      configured: true,
      runtimeIds: ['runtime_1'],
      defaultProfileId: 'profile_1',
      profiles: [
        {
          id: 'profile_1',
          displayName: 'Codex default',
          commandName: 'codex',
          enabled: true,
          isDefault: true,
          runtimeId: 'runtime_1',
          runtimeName: 'Local runtime'
        }
      ],
      models: [{ id: 'provider-default', label: 'Default', source: 'runtime' }]
    },
    {
      providerId: 'claude_cli',
      label: 'Claude Code',
      capability: 'local_cli_agent',
      configured: false,
      runtimeIds: [],
      defaultProfileId: null,
      profiles: [],
      models: [{ id: 'provider-default', label: 'Default', source: 'runtime' }]
    }
  ]
};

const readyPosture = getAgentProviderPosture(testAgent, providerOptions);
assert.equal(readyPosture.label, 'Codex');
assert.equal(readyPosture.tone, 'success');
assert.match(readyPosture.detail, /profile|个 profile/);

const unconfiguredPosture = getProviderOptionPosture(providerOptions.providers[1]);
assert.equal(unconfiguredPosture.tone, 'warning');
assert.equal(unconfiguredPosture.shortStatus.length > 0, true);
assert.equal(unconfiguredPosture.diagnostics.length > 0, true);

const workDraft = buildWorkDraftFromMessages(testAgent, [
  {
    id: 'u1',
    author: 'user',
    body: '# 做一个新品发布短视频脚本\n面向小红书用户。',
    createdAt: '2026-07-09T00:00:00.000Z'
  },
  {
    id: 'a1',
    author: 'agent',
    body: '结论：可以做 30 秒口播。\n\n下一步：确认产品卖点。',
    createdAt: '2026-07-09T00:00:02.000Z'
  }
]);
assert.ok(workDraft);
assert.equal(workDraft.title.includes('#'), false);
assert.equal(workDraft.brief.includes('用户输入'), true);
assert.equal(workDraft.brief.includes('智能体输出'), true);

const display = buildTaskResultDisplay(
  {
    displayText: 'Hi，我在。告诉我你要做哪个平台、账号方向、主题，或者你现在想完成什么内容工作。',
    sections: [
      {
        title: 'CLI 输出',
        items: ['Hi，我在。告诉我你要做哪个平台、账号方向、主题，或者你现在想完成什么内容工作。']
      }
    ],
    nextActions: ['检查 CLI 输出是否可进入内容项目。'],
    report: {
      provider: 'codex_cli'
    }
  },
  [
    {
      id: 'artifact_1',
      kind: 'report',
      filename: 'codex_cli-agent-response.json',
      contentType: 'application/json',
      byteSize: 123,
      storageUrl: null,
      access: {
        mode: 'runtime_local_file',
        localPath: '/Users/admin/.maxsocial/artifacts/task/codex_cli-agent-response.json'
      },
      metadata: {},
      createdAt: '2026-07-09T00:14:10.000Z'
    }
  ]
);
assert.equal(
  display.answer,
  'Hi，我在。告诉我你要做哪个平台、账号方向、主题，或者你现在想完成什么内容工作。'
);
assert.equal(display.details.length, 3);
assert.equal(display.details.some((detail) => detail.label === 'CLI 输出'), true);
assert.equal(display.details.some((detail) => detail.label === '下一步'), true);
assert.equal(display.details.some((detail) => detail.label === '产物'), true);

assert.equal(
  shouldRefreshTaskMessage({
    author: 'agent',
    taskId: 'cmrca2l8o0063w5vccsbzfmql',
    taskStatus: 'completed',
    taskResult: undefined
  }),
  true
);
assert.equal(
  shouldRefreshTaskMessage({
    author: 'agent',
    taskId: 'cmrca2l8o0063w5vccsbzfmql',
    taskStatus: 'completed',
    taskResult: { displayText: 'Hi，我在。' }
  }),
  false
);
assert.equal(
  shouldRefreshTaskMessage({
    author: 'user',
    taskId: 'cmrca2l8o0063w5vccsbzfmql',
    taskStatus: undefined,
    taskResult: undefined
  }),
  false
);

console.log('agent chat page tests passed');
