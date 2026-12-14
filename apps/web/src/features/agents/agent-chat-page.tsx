'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, FormEvent, KeyboardEvent } from 'react';
import { useVoiceTranscription, VoiceToggleButton, VoiceWaveformBar } from '../creator-projects/voice-input-button';

import {
  ApiError,
  archiveAgentProfile,
  cancelAgentTask,
  createAgentConversation,
  createAgentProfile,
  createAgentTask,
  createAgentFileAttachment,
  createAgentTextAttachment,
  createWorkFromAgent,
  getAgentTaskDiagnostics,
  getCurrentUser,
  getStoredWorkspaceId,
  listAgentProfileOptions,
  listAgentProviderOptions,
  listAgentProfiles,
  listAgentConversationMessages,
  listAgentConversations,
  listAgentRuntimes,
  listAgentTasks,
  updateAgentProfile,
  type AgentConversationMessageRecord,
  type AgentConversationRecord,
  type AgentProviderOptionsRecord,
  type AgentProfileRecord,
  type AgentTaskDiagnosticsRecord,
  type CurrentUserResponse,
  type AgentTaskRecord
} from '../../lib/api/client';
import { Badge, Button, Drawer, Input } from '../../ui/primitives';
import { MarkdownMessage } from '../../ui/patterns/markdown-message';
import { getRuntimeLocale, t, type MessageKey } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import {
  createPendingTextAttachment,
  createPendingFileAttachment,
  extractClipboardFiles,
  formatAttachmentByteSize,
  pastedTextAttachmentMaxBytes,
  pastedTextAttachmentMaxCount,
  prepareAttachmentFiles,
  shouldConvertPasteToAttachment,
  type PendingAttachment
} from './pasted-text-attachment';
import { TaskProgressTimeline } from './task-progress-timeline';

export type AgentId = string;
type AgentRuntimePreference = 'local_cli_agent' | 'media_runtime' | 'server_workflow';

export type AgentProfile = {
  id: AgentId;
  name: string;
  role: string;
  roleTags: string[];
  visibility: 'workspace' | 'personal';
  description: string;
  model: string;
  skills: string;
  skillTags: string[];
  runtime: string;
  agentProvider: string;
  preferredProfileId?: string;
  runtimePreference: AgentRuntimePreference;
  output: string;
  status: string;
  tone: 'success' | 'info' | 'warning';
};

type ChatMessage = {
  id: string;
  author: 'agent' | 'user';
  bodyKey?: MessageKey;
  body?: string;
  metaKey?: MessageKey;
  createdAt?: string;
  updatedAt?: string;
  taskId?: string;
  taskStatus?: AgentTaskRecord['status'];
  taskArtifacts?: NonNullable<AgentTaskRecord['artifacts']>;
  taskResult?: AgentTaskRecord['result'];
  taskTimeline?: AgentTaskDiagnosticsRecord['timeline'];
  taskStartedAt?: string | null;
  taskCompletedAt?: string | null;
  taskCheckedAt?: string;
  attachments?: Array<{filename:string;contentType:string;byteSize:number}>;
};

type TaskStatusLike = Pick<
  AgentTaskRecord,
  'id' | 'status' | 'failureReason' | 'createdAt' | 'claimedAt' | 'startedAt' | 'completedAt'
>;

type AgentWorkspaceState =
  | { status: 'loading' }
  | { status: 'ready'; workspaceId: string }
  | { status: 'anonymous' }
  | { status: 'error'; message: string };

const defaultAgentProvider = 'local_cli_agent';

const agentRoleOptions = [
  {
    value: 'editorial',
    label: t('agents.create.roleOption.editorial'),
    description: t('agents.create.roleOption.editorialDescription')
  },
  {
    value: 'copywriting',
    label: t('agents.create.roleOption.copywriting'),
    description: t('agents.create.roleOption.copywritingDescription')
  },
  {
    value: 'media',
    label: t('agents.create.roleOption.media'),
    description: t('agents.create.roleOption.mediaDescription')
  },
  {
    value: 'publishing',
    label: t('agents.create.roleOption.publishing'),
    description: t('agents.create.roleOption.publishingDescription')
  }
];

const agentSkillOptions = [
  {
    value: 'topic',
    label: t('agents.create.skillOption.topic'),
    description: t('agents.create.skillOption.topicDescription')
  },
  {
    value: 'script',
    label: t('agents.create.skillOption.script'),
    description: t('agents.create.skillOption.scriptDescription')
  },
  {
    value: 'platform',
    label: t('agents.create.skillOption.platform'),
    description: t('agents.create.skillOption.platformDescription')
  },
  {
    value: 'tts',
    label: t('agents.create.skillOption.tts'),
    description: t('agents.create.skillOption.ttsDescription')
  },
  {
    value: 'video',
    label: t('agents.create.skillOption.video'),
    description: t('agents.create.skillOption.videoDescription')
  },
  {
    value: 'publish',
    label: t('agents.create.skillOption.publish'),
    description: t('agents.create.skillOption.publishDescription')
  },
  {
    value: 'review',
    label: t('agents.create.skillOption.review'),
    description: t('agents.create.skillOption.reviewDescription')
  }
];

const agentProviderOptions = [
  {
    value: 'local_cli_agent',
    label: t('agents.create.providerAuto'),
    description: t('agents.create.providerAutoDescription')
  },
  {
    value: 'codex_cli',
    label: t('agents.create.providerCodex'),
    description: t('agents.create.providerCodexDescription')
  },
  {
    value: 'claude_cli',
    label: t('agents.create.providerClaude'),
    description: t('agents.create.providerClaudeDescription')
  },
  {
    value: 'opencode_cli',
    label: t('agents.create.providerOpenCode'),
    description: t('agents.create.providerOpenCodeDescription')
  },
  {
    value: 'antigravity_cli',
    label: t('virtualTeams.runtime.providerAntigravityCli'),
    description: t('agents.create.providerAntigravityDescription')
  }
];

const agentModelOptions = [
  { value: 'provider-default', label: t('agents.create.modelDefault') },
  { value: 'codex/default', label: t('agents.create.modelCodexDefault') },
  { value: 'claude/default', label: t('agents.create.modelClaudeDefault') },
  { value: 'opencode/default', label: t('agents.create.modelOpenCodeDefault') },
  { value: 'opencode/big-pickle', label: 'opencode/big-pickle' },
  { value: 'opencode/deepseek-v4-flash-free', label: 'opencode/deepseek-v4-flash-free' },
  { value: 'opencode/hy3-free', label: 'opencode/hy3-free' },
  { value: 'opencode/mimo-v2.5-free', label: 'opencode/mimo-v2.5-free' },
  { value: 'opencode/nemotron-3-ultra-free', label: 'opencode/nemotron-3-ultra-free' },
  { value: 'opencode/north-mini-code-free', label: 'opencode/north-mini-code-free' }
];

function fallbackAgentProviderOptions(): AgentProviderOptionsRecord {
  return {
    provider: 'agent_provider_options',
    defaultProviderId: defaultAgentProvider,
    providers: agentProviderOptions.map((option) => ({
      providerId: option.value,
      label: option.label,
      capability: 'local_cli_agent',
      configured: option.value === defaultAgentProvider,
      runtimeIds: [],
      defaultProfileId: null,
      profiles: [],
      models: [{ id: 'provider-default', label: t('agents.create.modelDefault'), source: 'static_fallback' }]
    }))
  };
}

async function selectAgentWorkspaceId(workspaces: CurrentUserResponse['workspaces']) {
  const storedWorkspaceId = getStoredWorkspaceId();
  const storedWorkspace = workspaces.find((workspace) => workspace.id === storedWorkspaceId);
  const orderedWorkspaces = [
    ...(storedWorkspace ? [storedWorkspace] : []),
    ...workspaces.filter((workspace) => workspace.id !== storedWorkspace?.id)
  ];

  for (const workspace of orderedWorkspaces) {
    try {
      const runtimes = await listAgentRuntimes(workspace.id);
      if (
        runtimes.some(
          (runtime) =>
            runtime.status === 'online' &&
            !runtime.disabledAt &&
            runtime.capabilities.includes('local_cli_agent')
        )
      ) {
        return workspace.id;
      }
    } catch {
      continue;
    }
  }

  return storedWorkspace?.id ?? workspaces[0]?.id;
}

export function AgentChatPage() {
  const searchParams = useSearchParams();
  const [activeAgentId, setActiveAgentId] = useState<AgentId | null>(null);
  const [customAgents, setCustomAgents] = useState<AgentProfile[]>([]);
  const [providerOptions, setProviderOptions] = useState<AgentProviderOptionsRecord>(fallbackAgentProviderOptions);
  const [isCreateAgentOpen, setIsCreateAgentOpen] = useState(false);
  const [isConfigPanelOpen, setIsConfigPanelOpen] = useState(true);
  const [editingAgent, setEditingAgent] = useState<AgentProfile | null>(null);
  const [isSavingAgent, setIsSavingAgent] = useState(false);
  const [archivingAgentId, setArchivingAgentId] = useState<AgentId | null>(null);
  const [isCreatingWork, setIsCreatingWork] = useState(false);
  const [agentActionError, setAgentActionError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [composerDragging,setComposerDragging]=useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cancellingTaskId, setCancellingTaskId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<AgentId, ChatMessage[]>>(createEmptyAgentMessages);
  const [conversationIds, setConversationIds] = useState<Record<AgentId, string | null>>(
    createEmptyAgentConversationIds
  );
  const [workspaceState, setWorkspaceState] = useState<AgentWorkspaceState>({ status: 'loading' });
  const agentVoice = useVoiceTranscription({
    workspaceId: workspaceState.status === 'ready' ? workspaceState.workspaceId : '',
    zh: getRuntimeLocale() === 'zh-CN',
    onError: (message) => setComposerError(message || null),
    onTranscript: (transcript) => {
      setDraft(current => current.trim() ? `${current.trimEnd()} ${transcript}` : transcript);
      setComposerError(null);
    }
  });
  const [messagesHydrated, setMessagesHydrated] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const attachmentInputRef=useRef<HTMLInputElement>(null);
  const watchedTaskIdsRef = useRef<Set<string>>(new Set());
  const visibleAgents = customAgents;
  const [isSkillPickerOpen, setIsSkillPickerOpen] = useState(false);
  const activeAgent = useMemo(
    () => visibleAgents.find((agent) => agent.id === activeAgentId) ?? visibleAgents[0] ?? null,
    [activeAgentId, visibleAgents]
  );
  const activeMessages = activeAgent ? messages[activeAgent.id] ?? [] : [];
  const activeQueuedMessages = activeMessages.filter(isQueuedTaskMessage);
  const activeConversationMessages = activeMessages.filter((message) => !isQueuedTaskMessage(message));

  useEffect(() => {
    const agentId = searchParams.get('agent');

    if (agentId && isAgentId(agentId) && visibleAgents.some((agent) => agent.id === agentId)) {
      setActiveAgentId(agentId);
    }
  }, [searchParams, visibleAgents]);

  useEffect(() => {
    let active = true;

    async function loadWorkspace() {
      try {
        const session = await getCurrentUser();
        const workspaceId = await selectAgentWorkspaceId(session.workspaces);
        if (!active) {
          return;
        }
        setWorkspaceState(workspaceId ? { status: 'ready', workspaceId } : { status: 'anonymous' });
      } catch (caught) {
        if (!active) {
          return;
        }
        setWorkspaceState({
          status: 'error',
          message: caught instanceof Error ? caught.message : t('agents.runtime.errorWorkspace')
        });
      }
    }

    void loadWorkspace();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (workspaceState.status !== 'ready') {
      return;
    }

    const workspaceId = workspaceState.workspaceId;
    let active = true;

    async function loadAgentProfiles() {
      try {
        const profiles = await listAgentProfileOptions(workspaceId);
        if (!active) {
          return;
        }
        setCustomAgents(profiles.customProfiles.map(agentProfileRecordToAgentProfile));
      } catch {
        try {
          const profiles = await listAgentProfiles(workspaceId);
          if (active) {
            setCustomAgents(profiles.map(agentProfileRecordToAgentProfile));
          }
        } catch {
          if (active) {
            setCustomAgents([]);
          }
        }
      }
    }

    void loadAgentProfiles();

    return () => {
      active = false;
    };
  }, [workspaceState]);

  useEffect(() => {
    if (visibleAgents.length === 0) {
      setActiveAgentId(null);
      return;
    }

    if (!activeAgentId || !visibleAgents.some((agent) => agent.id === activeAgentId)) {
      setActiveAgentId(visibleAgents[0].id);
    }
  }, [activeAgentId, visibleAgents]);

  useEffect(() => {
    if (workspaceState.status !== 'ready') {
      return;
    }

    const workspaceId = workspaceState.workspaceId;
    let active = true;

    async function loadProviderOptions() {
      try {
        const options = await listAgentProviderOptions(workspaceId);
        if (active) {
          setProviderOptions(options);
        }
      } catch {
        if (active) {
          setProviderOptions(fallbackAgentProviderOptions());
        }
      }
    }

    void loadProviderOptions();

    return () => {
      active = false;
    };
  }, [workspaceState]);

  useEffect(() => {
    if (workspaceState.status !== 'ready') {
      return;
    }

    const workspaceId = workspaceState.workspaceId;
    let active = true;

    async function loadConversations() {
      try {
        const [conversations, tasks] = await Promise.all([
          listAgentConversations(workspaceId),
          listAgentTasks(workspaceId)
        ]);
        const latestByAgent = pickLatestConversationsByAgent(conversations);
        const conversationEntries = await Promise.all(
          visibleAgents.map(async (agent) => {
            const agentId = agent.id;
            const conversation = latestByAgent[agentId];
            if (!conversation) {
              return [agentId, null, [] as ChatMessage[]] as const;
            }

            const conversationMessages = await listAgentConversationMessages(
              workspaceId,
              conversation.id
            );
            return [
              agentId,
              conversation.id,
              mergeConversationMessagesWithTasks(conversationMessages, tasks)
            ] as const;
          })
        );

        if (!active) {
          return;
        }

        const nextMessages = createEmptyAgentMessages();
        const nextConversationIds = createEmptyAgentConversationIds();
        for (const [agentId, conversationId, agentMessages] of conversationEntries) {
          nextMessages[agentId] = agentMessages;
          nextConversationIds[agentId] = conversationId;
        }
        setMessages((current) => ({ ...current, ...nextMessages }));
        setConversationIds((current) => ({ ...current, ...nextConversationIds }));
      } catch {
        if (!active) {
          return;
        }
        setMessages((current) => ({ ...current, ...createEmptyAgentMessages() }));
        setConversationIds((current) => ({ ...current, ...createEmptyAgentConversationIds() }));
      } finally {
        if (active) {
          setMessagesHydrated(true);
        }
      }
    }

    setMessagesHydrated(false);
    void loadConversations();

    return () => {
      active = false;
    };
  }, [visibleAgents, workspaceState]);

  useEffect(() => {
    if (workspaceState.status !== 'ready' || !messagesHydrated) {
      return;
    }

    for (const agentId of visibleAgents.map((agent) => agent.id)) {
      for (const message of messages[agentId] ?? []) {
        if (shouldRefreshTaskMessage(message) && message.taskId) {
          void watchTaskStatus(workspaceState.workspaceId, agentId, message.id, message.taskId);
        }
      }
    }
  }, [messages, messagesHydrated, visibleAgents, workspaceState]);

  useEffect(() => {
    const messageList = messagesRef.current;
    if (!messageList) {
      return;
    }

    messageList.scrollTop = messageList.scrollHeight;
  }, [activeAgentId, activeMessages.length]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    if (!activeAgent || !activeAgentId) {
      setIsCreateAgentOpen(true);
      return;
    }

    const prompt = draft.trim() || (pendingAttachments.length > 0 ? t('agents.composer.attachmentOnlyPrompt') : '');
    if (!prompt) {
      return;
    }

    if (workspaceState.status !== 'ready') {
      setComposerError(
        workspaceState.status === 'loading'
          ? t('agents.runtime.loadingWorkspace')
          : workspaceState.status === 'anonymous'
            ? t('agents.runtime.noWorkspace')
            : workspaceState.message
      );
      return;
    }

    try {
      setIsSubmitting(true);
      setComposerError(null);
      const conversationId = await ensureConversation(activeAgentId, prompt);
      const uploadedAttachments = await Promise.all(
        pendingAttachments.map((attachment) => attachment.content!==undefined?createAgentTextAttachment({
            workspaceId: workspaceState.workspaceId,
            filename: attachment.filename,
            contentType: 'text/plain',
            content: attachment.content
          }):createAgentFileAttachment({workspaceId:workspaceState.workspaceId,filename:attachment.filename,contentType:attachment.contentType,contentBase64:attachment.contentBase64??''})
        )
      );
      const task = await createAgentTask({
        workspaceId: workspaceState.workspaceId,
        conversationId,
        ...(uploadedAttachments.length > 0
          ? { attachmentIds: uploadedAttachments.map((attachment) => attachment.id) }
          : {}),
        kind: runtimeTaskKindForAgent(activeAgent),
        input: buildAgentChatTaskInput(activeAgentId, activeAgent, prompt)
      });

      const sentAt = Date.now();
      const sentAtIso = new Date(sentAt).toISOString();
      const pendingMessageId = `${activeAgentId}-agent-${sentAt}`;
      const visiblePrompt = draft.trim()
        ? draft.trim()
        : `${t('agents.composer.attachmentOnlyMessage')} ${pendingAttachments.map((attachment) => attachment.filename).join(', ')}`;
      setMessages((current) => ({
        ...current,
        [activeAgentId]: [
          ...(current[activeAgentId] ?? []),
          {
            id: `${activeAgentId}-user-${sentAt}`,
            author: 'user',
            body: visiblePrompt,
            metaKey: 'agents.message.meta.operator',
            attachments: pendingAttachments.map(item=>({filename:item.filename,contentType:item.contentType,byteSize:item.byteSize})),
            createdAt: sentAtIso,
            updatedAt: sentAtIso
          },
          {
            id: pendingMessageId,
            author: 'agent',
            body: formatTaskCreatedMessage(task),
            metaKey: metaKeyForTaskStatus(task.status),
            taskId: task.id,
            taskStatus: task.status,
            createdAt: sentAtIso,
            updatedAt: task.updatedAt
          }
        ]
      }));
      setDraft('');
      setPendingAttachments([]);

      void watchTaskStatus(workspaceState.workspaceId, activeAgentId, pendingMessageId, task.id);
    } catch (caught) {
      setComposerError(
        caught instanceof ApiError && caught.status === 413
          ? t('agents.runtime.requestTooLarge')
          : caught instanceof Error
            ? `${t('agents.runtime.createTaskFailed')}：${caught.message}`
            : t('agents.runtime.createTaskFailed')
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleComposerPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files=extractClipboardFiles(event.clipboardData);
    if(files.length){event.preventDefault();void addComposerFiles(files);return;}
    const pastedText = event.clipboardData.getData('text/plain');
    if (!pastedText || !shouldConvertPasteToAttachment(pastedText)) {
      return;
    }

    event.preventDefault();
    const attachment = createPendingTextAttachment(pastedText, pendingAttachments.length + 1);
    if (attachment.byteSize > pastedTextAttachmentMaxBytes) {
      setComposerError(t('agents.composer.attachmentTooLarge'));
      return;
    }
    if (pendingAttachments.length >= pastedTextAttachmentMaxCount) {
      setComposerError(t('agents.composer.attachmentLimit'));
      return;
    }

    setPendingAttachments((current) => [...current, attachment]);
    setComposerError(null);
  }

  async function addComposerFiles(files:File[]){
    setComposerDragging(false);
    if(!files.length)return;
    if(pendingAttachments.length+files.length>pastedTextAttachmentMaxCount){setComposerError(t('agents.composer.attachmentLimit'));return;}
    const prepared=await prepareAttachmentFiles(files);
    if(prepared.some(file=>!file.size||file.size>pastedTextAttachmentMaxBytes)){setComposerError(t('agents.composer.attachmentTooLarge'));return;}
    try{
      const next=await Promise.all(prepared.map((file,index)=>createPendingFileAttachment(file,pendingAttachments.length+index+1)));
      setPendingAttachments(current=>[...current,...next]);
      setComposerError(null);
    }catch(caught){setComposerError(caught instanceof Error?caught.message:t('agents.runtime.requestTooLarge'));}
  }

  function handleComposerDrop(event:DragEvent<HTMLDivElement>){event.preventDefault();void addComposerFiles(Array.from(event.dataTransfer.files));}

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if(event.key!=='Enter'||event.nativeEvent.isComposing)return;
    event.preventDefault();
    if(event.shiftKey){const input=event.currentTarget;input.setRangeText('\n',input.selectionStart,input.selectionEnd,'end');setDraft(input.value);return;}
    event.currentTarget.form?.requestSubmit();
  }

  function handleNewConversation() {
    if (!activeAgentId) {
      return;
    }

    setDraft('');
    setPendingAttachments([]);
    setComposerError(null);
    setMessages((current) => ({
      ...current,
      [activeAgentId]: []
    }));
    setConversationIds((current) => ({
      ...current,
      [activeAgentId]: null
    }));
  }

  async function handleCreateAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (workspaceState.status !== 'ready') {
      return;
    }

    const payload = buildAgentProfilePayload(new FormData(event.currentTarget), providerOptions);

    if (!payload.name || !payload.description) {
      return;
    }

    const agentRecord = await createAgentProfile({
      workspaceId: workspaceState.workspaceId,
      ...payload,
      expectedOutput: t('agents.create.defaultOutput'),
      metadata: buildAgentProfileMetadata(payload.agentProvider, payload.preferredProfileId, 'agent-chat-create-drawer')
    });
    const agent = agentProfileRecordToAgentProfile(agentRecord);

    setCustomAgents((current) => [...current, agent]);
    setMessages((current) => ({ ...current, [agent.id]: [] }));
    setConversationIds((current) => ({ ...current, [agent.id]: null }));
    setActiveAgentId(agent.id);
    setDraft('');
    setIsSkillPickerOpen(false);
    setIsCreateAgentOpen(false);
  }

  async function handleUpdateAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (workspaceState.status !== 'ready' || !editingAgent) {
      return;
    }

    const payload = buildAgentProfilePayload(new FormData(event.currentTarget), providerOptions, editingAgent);
    if (!payload.name || !payload.description) {
      return;
    }

    try {
      setIsSavingAgent(true);
      setAgentActionError(null);
      const agentRecord = await updateAgentProfile({
        workspaceId: workspaceState.workspaceId,
        agentProfileId: editingAgent.id,
        ...payload,
        expectedOutput: editingAgent.output,
        metadata: buildAgentProfileMetadata(payload.agentProvider, payload.preferredProfileId, 'agent-chat-edit-drawer')
      });
      const updatedAgent = agentProfileRecordToAgentProfile(agentRecord);
      setCustomAgents((current) =>
        current.map((agent) => (agent.id === updatedAgent.id ? updatedAgent : agent))
      );
      setEditingAgent(null);
    } catch (caught) {
      setAgentActionError(
        caught instanceof Error ? `${t('agents.edit.failed')}：${caught.message}` : t('agents.edit.failed')
      );
    } finally {
      setIsSavingAgent(false);
    }
  }

  async function handleArchiveAgent(agent: AgentProfile) {
    if (workspaceState.status !== 'ready') {
      return;
    }

    if (!window.confirm(t('agents.archive.confirm'))) {
      return;
    }

    try {
      setArchivingAgentId(agent.id);
      setAgentActionError(null);
      await archiveAgentProfile({
        workspaceId: workspaceState.workspaceId,
        agentProfileId: agent.id,
        reason: 'Archived from agent setup panel'
      });
      setCustomAgents((current) => current.filter((customAgent) => customAgent.id !== agent.id));
      setMessages((current) => {
        const next = { ...current };
        delete next[agent.id];
        return next;
      });
      setConversationIds((current) => {
        const next = { ...current };
        delete next[agent.id];
        return next;
      });
      if (activeAgentId === agent.id) {
        const nextAgent = customAgents.find((customAgent) => customAgent.id !== agent.id);
        setActiveAgentId(nextAgent?.id ?? null);
      }
      if (editingAgent?.id === agent.id) {
        setEditingAgent(null);
      }
    } catch (caught) {
      setAgentActionError(
        caught instanceof Error ? `${t('agents.archive.failed')}：${caught.message}` : t('agents.archive.failed')
      );
    } finally {
      setArchivingAgentId(null);
    }
  }

  async function handleCreateWorkFromChat() {
    if (workspaceState.status !== 'ready') {
      setAgentActionError(t('agents.runtime.noWorkspace'));
      return;
    }

    if (!activeAgent || !activeAgentId) {
      setAgentActionError(t('agents.empty.noAgentsTitle'));
      setIsCreateAgentOpen(true);
      return;
    }

    const conversationId = conversationIds[activeAgentId];
    const workDraft = buildWorkDraftFromMessages(activeAgent, activeMessages);
    if (!workDraft) {
      setAgentActionError(t('agents.work.create.empty'));
      return;
    }

    try {
      setIsCreatingWork(true);
      setAgentActionError(null);
      const intake = await createWorkFromAgent({
        workspaceId: workspaceState.workspaceId,
        agentId: activeAgentId,
        ...(conversationId ? { conversationId } : {}),
        title: workDraft.title,
        brief: workDraft.brief,
        category: activeAgent.roleTags[0] ?? activeAgent.role,
        targetPlatforms: []
      });
      window.location.href = `/works?workId=${intake.project.id}`;
    } catch (caught) {
      setAgentActionError(
        caught instanceof Error ? `${t('agents.work.create.failed')}：${caught.message}` : t('agents.work.create.failed')
      );
    } finally {
      setIsCreatingWork(false);
    }
  }

  async function ensureConversation(agentId: AgentId, prompt: string) {
    if (workspaceState.status !== 'ready') {
      throw new Error(t('agents.runtime.noWorkspace'));
    }

    const existingConversationId = conversationIds[agentId];
    if (existingConversationId) {
      return existingConversationId;
    }

    const conversation = await createAgentConversation({
      workspaceId: workspaceState.workspaceId,
      agentId,
      title: prompt.slice(0, 80)
    });
    setConversationIds((current) => ({
      ...current,
      [agentId]: conversation.id
    }));
    return conversation.id;
  }

  function updateAgentMessage(agentId: AgentId, messageId: string, patch: Partial<ChatMessage>) {
    setMessages((current) => ({
      ...current,
      [agentId]: (current[agentId] ?? []).map((message) =>
        message.id === messageId
          ? { ...message, ...patch, updatedAt: patch.updatedAt ?? new Date().toISOString() }
          : message
      )
    }));
  }

  async function handleCancelTask(message: ChatMessage) {
    if (
      workspaceState.status !== 'ready' ||
      !activeAgent ||
      !message.taskId ||
      !message.taskStatus ||
      !isCancellableTaskStatus(message.taskStatus)
    ) {
      return;
    }

    if (!window.confirm(t('agents.runtime.cancelConfirm'))) {
      return;
    }

    try {
      setCancellingTaskId(message.taskId);
      setComposerError(null);
      const cancelledTask = await cancelAgentTask({
        workspaceId: workspaceState.workspaceId,
        taskId: message.taskId,
        reason: t('agents.runtime.cancelReason')
      });
      updateAgentMessage(activeAgent.id, message.id, {
        body: formatTaskStatusMessage(cancelledTask, cancelledTask.artifacts ?? [], cancelledTask.updatedAt),
        metaKey: metaKeyForTaskStatus(cancelledTask.status),
        taskStatus: cancelledTask.status,
        taskArtifacts: cancelledTask.artifacts ?? [],
        taskResult: cancelledTask.result,
        taskCompletedAt: cancelledTask.completedAt,
        taskCheckedAt: cancelledTask.updatedAt,
        updatedAt: cancelledTask.updatedAt
      });
    } catch (caught) {
      setComposerError(
        caught instanceof Error
          ? `${t('agents.runtime.cancelFailed')}：${caught.message}`
          : t('agents.runtime.cancelFailed')
      );
    } finally {
      setCancellingTaskId(null);
    }
  }

  async function watchTaskStatus(workspaceId: string, agentId: AgentId, messageId: string, taskId: string) {
    if (watchedTaskIdsRef.current.has(taskId)) {
      return;
    }

    watchedTaskIdsRef.current.add(taskId);
    const maxAttempts = 240;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, attempt < 10 ? 1500 : 3000));
      try {
        const diagnostics = await getAgentTaskDiagnostics(workspaceId, taskId);
        const taskDisplay = buildTaskResultDisplay(diagnostics.result, diagnostics.artifacts);
        updateAgentMessage(agentId, messageId, {
          body:
            diagnostics.task.status === 'completed' && taskDisplay.answer
              ? taskDisplay.answer
              : `${formatTaskStatusMessage(diagnostics.task, diagnostics.artifacts, diagnostics.checkedAt)}${formatDiagnosticsHint(diagnostics)}`,
          metaKey: metaKeyForTaskStatus(diagnostics.task.status),
          taskId,
          taskStatus: diagnostics.task.status,
          taskArtifacts: diagnostics.artifacts,
          taskResult: diagnostics.result,
          taskTimeline: diagnostics.timeline,
          taskStartedAt: diagnostics.task.startedAt,
          taskCompletedAt: diagnostics.task.completedAt,
          taskCheckedAt: diagnostics.checkedAt,
          updatedAt: diagnostics.task.completedAt ?? diagnostics.checkedAt
        });

        if (isTerminalTaskStatus(diagnostics.task.status)) {
          watchedTaskIdsRef.current.delete(taskId);
          return;
        }
      } catch {
        watchedTaskIdsRef.current.delete(taskId);
        return;
      }
    }
  }

  return (
    <div className="ms-agents-page">
      <section
        className={cn('ms-agent-workbench', (!isConfigPanelOpen || !activeAgent) && 'ms-agent-workbench--config-collapsed')}
        aria-label={t('agents.workbench.label')}
      >
        <aside className="ms-agent-sidebar" aria-label={t('agents.list.label')}>
          <div className="ms-agent-sidebar__header">
            <div>
              <button className="ms-agent-new-chat-button" onClick={() => setIsCreateAgentOpen(true)} type="button">
                {t('agents.list.title')}
              </button>
              <p>{t('agents.list.description')}</p>
            </div>
          </div>
          <div className="ms-agent-list" role="list">
            {visibleAgents.length > 0 ? visibleAgents.map((agent) => {
              const isActive = agent.id === activeAgentId;
              const threadCount = messages[agent.id]?.length ?? 0;
              const providerPosture = getAgentProviderPosture(agent, providerOptions);

              return (
                <button
                  aria-pressed={isActive}
                  className={cn('ms-agent-list__item', isActive && 'ms-agent-list__item--active')}
                  key={agent.id}
                  onClick={() => setActiveAgentId(agent.id)}
                  type="button"
                >
                  <span className="ms-agent-avatar" aria-hidden="true">
                    {agent.name.slice(0, 1)}
                  </span>
                  <span className="ms-agent-list__content">
                    <span>
                      <strong>{agent.name}</strong>
                    </span>
                    <small>{agent.role}</small>
                    <small className="ms-agent-list__provider">{providerPosture.label}</small>
                  </span>
                  <span className="ms-agent-list__meta">
                    <Badge tone={providerPosture.tone}>{providerPosture.shortStatus}</Badge>
                    <small>{threadCount}</small>
                  </span>
                </button>
              );
            }) : null}
          </div>
        </aside>

        <section className="ms-agent-chat" aria-labelledby="agent-chat-title">
          {activeAgent ? (
            <>
              <header className="ms-agent-chat__header">
                <div className="ms-agent-chat__identity">
                  <span className="ms-agent-avatar ms-agent-avatar--large" aria-hidden="true">
                    {activeAgent.name.slice(0, 1)}
                  </span>
                  <div>
                    <h2 id="agent-chat-title">{activeAgent.name}</h2>
                    <p>{activeAgent.description}</p>
                  </div>
                </div>
                <div className="ms-agent-chat__actions">
                  <Button onClick={handleNewConversation} size="sm" variant="ghost">
                    {t('agents.chat.newThread')}
                  </Button>
                  <Badge tone={activeAgent.tone}>{activeAgent.status}</Badge>
                  {!isConfigPanelOpen ? (
                    <Button
                      aria-controls="agent-config-panel"
                      aria-expanded={false}
                      aria-label={t('agents.roleConfig.expand')}
                      className="ms-agent-config-toggle"
                      onClick={() => setIsConfigPanelOpen(true)}
                      size="icon"
                      title={t('agents.roleConfig.expand')}
                      variant="ghost"
                    >
                      <AgentConfigPanelIcon direction="expand" />
                    </Button>
                  ) : null}
                </div>
              </header>

              <div className="ms-agent-chat__messages" aria-live="polite" ref={messagesRef}>
                {activeConversationMessages.length > 0 ? (
                  activeConversationMessages.map((message) => (
                    <article
                      className={cn(
                        'ms-agent-message',
                        message.author === 'user' ? 'ms-agent-message--user' : 'ms-agent-message--agent'
                      )}
                      key={message.id}
                    >
                      <div className="ms-agent-message__bubble">
                        {message.author === 'agent' && message.taskId && message.taskStatus && isTerminalTaskStatus(message.taskStatus) ? (
                          <TaskProgressTimeline
                            checkedAt={message.taskCheckedAt}
                            completedAt={message.taskCompletedAt}
                            startedAt={message.taskStartedAt}
                            status={message.taskStatus}
                            timeline={message.taskTimeline ?? []}
                          />
                        ) : null}
                        <MarkdownMessage compact={message.author === 'user'}>
                          {formatVisibleMessageBody(message)}
                        </MarkdownMessage>
                        {message.attachments?.length ? <div className="ms-agent-message-attachments">{message.attachments.map((item,index)=><span key={`${item.filename}-${index}`}>{item.filename}<small>{formatAttachmentByteSize(item.byteSize)}</small></span>)}</div>:null}
                        {message.author === 'agent' && message.taskId && message.taskStatus && !isTerminalTaskStatus(message.taskStatus) ? (
                          <TaskProgressTimeline
                            checkedAt={message.taskCheckedAt}
                            completedAt={message.taskCompletedAt}
                            startedAt={message.taskStartedAt}
                            status={message.taskStatus}
                            timeline={message.taskTimeline ?? []}
                          />
                        ) : null}
                        {message.author === 'agent' && message.taskId && message.taskStatus && isCancellableTaskStatus(message.taskStatus) ? (
                          <div className="ms-agent-task-actions">
                            <Button
                              isLoading={cancellingTaskId === message.taskId}
                              onClick={() => void handleCancelTask(message)}
                              size="sm"
                              variant="ghost"
                            >
                              {t('agents.runtime.cancelTask')}
                            </Button>
                          </div>
                        ) : null}
                        {message.author === 'agent' && message.taskId && message.taskStatus === 'completed' ? (
                          <TaskResultSummary
                            artifacts={message.taskArtifacts ?? []}
                            result={message.taskResult}
                            taskId={message.taskId}
                          />
                        ) : null}
                      </div>
                      {message.metaKey || message.createdAt || message.updatedAt ? (
                        <span className="ms-agent-message__meta">
                          {[message.metaKey ? t(message.metaKey) : null, formatMessageTime(message.updatedAt ?? message.createdAt)]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      ) : null}
                    </article>
                  ))
                ) : (
                  <div className="ms-agent-chat__empty">
                    <strong>{t('agents.empty.title')}</strong>
                    <span>{t('agents.empty.description')}</span>
                  </div>
                )}
              </div>

              <form className="ms-agent-composer" onSubmit={handleSubmit}>
                {activeQueuedMessages.length > 0 ? (
                  <section className="ms-agent-task-queue" aria-label={t('agents.runtime.queueLabel')}>
                    <div className="ms-agent-task-queue__header">
                      <strong>{t('agents.runtime.queueTitle')}</strong>
                      <span>{activeQueuedMessages.length}</span>
                    </div>
                    <div className="ms-agent-task-queue__items">
                      {activeQueuedMessages.map((message) => (
                        <div className="ms-agent-task-queue__item" key={message.id}>
                          <span className="ms-agent-progress__live-dot" aria-hidden="true" />
                          <span className="ms-agent-task-queue__copy">
                            <strong>#{message.taskId ? shortTaskId(message.taskId) : ''}</strong>
                            <small>{t('agents.runtime.queueWaiting')}</small>
                          </span>
                          <Button
                            isLoading={cancellingTaskId === message.taskId}
                            onClick={() => void handleCancelTask(message)}
                            size="sm"
                            variant="ghost"
                          >
                            {t('agents.runtime.cancelTask')}
                          </Button>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}
                <label className="ms-sr-only" htmlFor="agent-composer-input">
                  {t('agents.composer.label')}
                </label>
                <div className="ms-agent-composer__surface" data-dragging={composerDragging||undefined}
                  onDragEnter={event=>{event.preventDefault();setComposerDragging(true);}}
                  onDragOver={event=>event.preventDefault()}
                  onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setComposerDragging(false);}}
                  onDrop={handleComposerDrop}>
                  {pendingAttachments.length > 0 ? (
                    <div className="ms-agent-composer__attachments" aria-label={t('agents.composer.attachments')}>
                      {pendingAttachments.map((attachment) => (
                        <div className="ms-agent-attachment" key={attachment.id}>
                          <span className="ms-agent-attachment__icon" aria-hidden="true">
                            TXT
                          </span>
                          <span className="ms-agent-attachment__copy">
                            <strong>{attachment.filename}</strong>
                            <span>{formatAttachmentByteSize(attachment.byteSize)} · {t('agents.composer.textAttachment')}</span>
                          </span>
                          <button
                            aria-label={`${t('agents.composer.removeAttachment')} ${attachment.filename}`}
                            className="ms-agent-attachment__remove"
                            onClick={() => {
                              setPendingAttachments((current) => current.filter((item) => item.id !== attachment.id));
                              setComposerError(null);
                            }}
                            title={t('agents.composer.removeAttachment')}
                            type="button"
                          >
                            <span aria-hidden="true">×</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <input ref={attachmentInputRef} className="ms-sr-only" type="file" multiple onChange={event=>{void addComposerFiles(Array.from(event.currentTarget.files??[]));event.currentTarget.value='';}}/>
                  {agentVoice.isBusy ? (
                    <VoiceWaveformBar phase={agentVoice.phase} elapsed={agentVoice.elapsed} levels={agentVoice.levels} zh={getRuntimeLocale() === 'zh-CN'} />
                  ) : <>
                    <button className="ms-agent-attach-button" type="button" aria-label={getRuntimeLocale()==='zh-CN'?'添加附件':'Add attachments'} title={getRuntimeLocale()==='zh-CN'?'添加附件':'Add attachments'} onClick={()=>attachmentInputRef.current?.click()}><span aria-hidden="true" /></button>
                    <textarea
                      aria-label={t('agents.composer.label')}
                      id="agent-composer-input"
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      onPaste={handleComposerPaste}
                      placeholder={t('agents.composer.placeholder')}
                      rows={1}
                      value={draft}
                    />
                  </>}
                  <VoiceToggleButton
                    phase={agentVoice.phase}
                    disabled={isSubmitting || workspaceState.status !== 'ready'}
                    zh={getRuntimeLocale() === 'zh-CN'}
                    onClick={agentVoice.toggle}
                  />
                  <button
                    aria-label={t('agents.composer.send')}
                    aria-busy={isSubmitting}
                    className="ms-agent-send-button"
                    disabled={isSubmitting || agentVoice.isBusy || (!draft.trim() && pendingAttachments.length === 0)}
                    type="submit"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24">
                      <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />
                    </svg>
                  </button>
                </div>
                {composerError ? <span className="ms-agent-composer__error" role="alert">{composerError}</span> : null}
                <span className="ms-agent-composer__hint">{t('agents.composer.hint')}</span>
              </form>
            </>
          ) : (
            <div className="ms-agent-chat__no-agent">
              <strong id="agent-chat-title">{t('agents.empty.noAgentsTitle')}</strong>
              <span>{t('agents.empty.noAgentsDescription')}</span>
              <Button onClick={() => setIsCreateAgentOpen(true)} size="sm" variant="primary">
                {t('agents.create.title')}
              </Button>
            </div>
          )}
        </section>

        <aside
          aria-hidden={!isConfigPanelOpen}
          aria-labelledby="agent-config-title"
          className="ms-agent-config"
          id="agent-config-panel"
        >
          {activeAgent ? (() => {
            const providerPosture = getAgentProviderPosture(activeAgent, providerOptions);
            return (
              <>
          <div className="ms-agent-config__header">
            <div className="ms-agent-config__identity">
              <span className="ms-agent-avatar" aria-hidden="true">
                {activeAgent.name.slice(0, 1)}
              </span>
              <div>
                <h2 id="agent-config-title">{t('agents.roleConfig.title')}</h2>
                <p>{activeAgent.role}</p>
              </div>
            </div>
            <Button
              aria-controls="agent-config-panel"
              aria-expanded
              aria-label={t('agents.roleConfig.collapse')}
              className="ms-agent-config-toggle"
              onClick={() => setIsConfigPanelOpen(false)}
              size="icon"
              title={t('agents.roleConfig.collapse')}
              variant="ghost"
            >
              <AgentConfigPanelIcon direction="collapse" />
            </Button>
          </div>
          <div className="ms-agent-config__actions">
            <Button
              onClick={() => {
                setAgentActionError(null);
                setEditingAgent(activeAgent);
                setIsSkillPickerOpen(false);
              }}
              size="sm"
              variant="secondary"
            >
              {t('agents.action.edit')}
            </Button>
            <Button
              disabled={archivingAgentId === activeAgent.id}
              isLoading={archivingAgentId === activeAgent.id}
              onClick={() => void handleArchiveAgent(activeAgent)}
              size="sm"
              variant="danger"
            >
              {t('agents.action.archive')}
            </Button>
          </div>
          {agentActionError ? <p className="ms-agent-config__error">{agentActionError}</p> : null}
          <dl className="ms-agent-config__list">
            <div>
              <dt>{t('agents.roleConfig.description')}</dt>
              <dd>{activeAgent.description}</dd>
            </div>
            <div>
              <dt>{t('agents.roleConfig.roles')}</dt>
              <dd>{activeAgent.roleTags.join(' / ')}</dd>
            </div>
            <div>
              <dt>{t('agents.roleConfig.defaultSkills')}</dt>
              <dd>{activeAgent.skills}</dd>
            </div>
            <div>
              <dt>{t('agents.roleConfig.runtime')}</dt>
              <dd>
                <span className="ms-agent-provider-posture">
                  <span>{providerPosture.label}</span>
                  <Badge tone={providerPosture.tone}>{providerPosture.shortStatus}</Badge>
                </span>
                <small>{providerPosture.detail}</small>
                {providerPosture.diagnostics.length > 0 ? (
                  <ul className="ms-agent-provider-diagnostics">
                    {providerPosture.diagnostics.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>{t('agents.roleConfig.model')}</dt>
              <dd>{activeAgent.model}</dd>
            </div>
            <div>
              <dt>{t('agents.roleConfig.output')}</dt>
              <dd>{activeAgent.output}</dd>
            </div>
          </dl>
          <div className="ms-agent-work-handoff">
            <strong>{t('agents.roleConfig.createWork')}</strong>
            <p>{t('agents.roleConfig.createWorkDescription')}</p>
            <Link className="ms-button ms-button--secondary ms-button--sm" href={`/works?planAgentId=${activeAgent.id}`}>
              <span>{t('agents.work.planTwoWeeks')}</span>
            </Link>
            <Button
              disabled={activeMessages.length === 0 || isCreatingWork}
              isLoading={isCreatingWork}
              onClick={() => void handleCreateWorkFromChat()}
              size="sm"
              variant="primary"
            >
              {t('agents.work.create.submit')}
            </Button>
            <Link href="/works">{t('nav.works')}</Link>
          </div>
              </>
            );
          })() : (
            <div className="ms-agent-config__empty">
              <strong id="agent-config-title">{t('agents.empty.noAgentsTitle')}</strong>
              <span>{t('agents.empty.noAgentsDescription')}</span>
            </div>
          )}
        </aside>
      </section>
      <Drawer
        className="ms-create-agent-drawer"
        description={t('agents.create.description')}
        isOpen={isCreateAgentOpen}
        onClose={() => setIsCreateAgentOpen(false)}
        title={t('agents.create.title')}
      >
        <form className="ms-create-agent-form" onSubmit={handleCreateAgent}>
          <AgentProfileFormFields
            isSkillPickerOpen={isSkillPickerOpen}
            onToggleSkillPicker={() => setIsSkillPickerOpen((current) => !current)}
            providerOptions={providerOptions}
          />
          <div className="ms-create-agent-form__footer">
            <Button onClick={() => setIsCreateAgentOpen(false)} variant="ghost">
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary">
              {t('agents.create.submit')}
            </Button>
          </div>
        </form>
      </Drawer>
      <Drawer
        className="ms-create-agent-drawer"
        description={t('agents.edit.description')}
        isOpen={Boolean(editingAgent)}
        onClose={() => {
          setEditingAgent(null);
          setAgentActionError(null);
        }}
        title={t('agents.edit.title')}
      >
        {editingAgent ? (
          <form className="ms-create-agent-form" key={editingAgent.id} onSubmit={handleUpdateAgent}>
            <AgentProfileFormFields
              agent={editingAgent}
              isSkillPickerOpen
              onToggleSkillPicker={() => undefined}
              providerOptions={providerOptions}
            />
            <div className="ms-create-agent-form__footer">
              <Button
                onClick={() => {
                  setEditingAgent(null);
                  setAgentActionError(null);
                }}
                variant="ghost"
              >
                {t('common.cancel')}
              </Button>
              <Button isLoading={isSavingAgent} type="submit" variant="primary">
                {t('agents.edit.submit')}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>
    </div>
  );
}

function createEmptyAgentMessages(): Record<AgentId, ChatMessage[]> {
  return {};
}

function createEmptyAgentConversationIds(): Record<AgentId, string | null> {
  return {};
}

function AgentProfileFormFields({
  agent,
  isSkillPickerOpen,
  onToggleSkillPicker,
  providerOptions
}: {
  agent?: AgentProfile;
  isSkillPickerOpen: boolean;
  onToggleSkillPicker: () => void;
  providerOptions: AgentProviderOptionsRecord;
}) {
  const selectedProviderId = agent?.agentProvider ?? providerOptions.defaultProviderId;

  return (
    <>
      <section className="ms-create-agent-form__section">
        <Input
          autoFocus
          defaultValue={agent?.name ?? ''}
          label={t('agents.create.name')}
          name="agentName"
          placeholder={t('agents.create.namePlaceholder')}
          required
        />
        <label className="ms-field">
          <span className="ms-field__label">{t('agents.create.descriptionField')}</span>
          <textarea
            className="ms-input ms-textarea ms-create-agent-form__description"
            defaultValue={agent?.description ?? ''}
            maxLength={4000}
            name="agentDescription"
            placeholder={t('agents.create.descriptionPlaceholder')}
            required
            rows={5}
          />
          <span className="ms-create-agent-form__hint">{t('agents.create.descriptionHint')}</span>
        </label>
      </section>

      <section className="ms-create-agent-form__section">
        <fieldset className="ms-create-agent-form__fieldset">
          <legend>{t('agents.create.roles')}</legend>
          <p>{t('agents.create.rolesDescription')}</p>
          <div className="ms-create-agent-choice-grid">
            {agentRoleOptions.map((option) => (
              <label className="ms-create-agent-choice" key={option.value}>
                <input
                  defaultChecked={agent?.roleTags.includes(option.label)}
                  name="agentRoles"
                  type="checkbox"
                  value={option.label}
                />
                <span>
                  <strong>{option.label}</strong>
                  <small>{option.description}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="ms-create-agent-form__fieldset">
          <legend>{t('agents.create.skills')}</legend>
          <p>{t('agents.create.skillsDescription')}</p>
          <button
            aria-expanded={isSkillPickerOpen}
            className="ms-create-agent-add-skill"
            onClick={onToggleSkillPicker}
            type="button"
          >
            {t('agents.create.addSkill')}
          </button>
          {isSkillPickerOpen ? (
            <div className="ms-create-agent-skill-list">
              {agentSkillOptions.map((option) => (
                <label className="ms-create-agent-skill" key={option.value}>
                  <input
                    defaultChecked={agent?.skillTags.includes(option.label)}
                    name="agentSkills"
                    type="checkbox"
                    value={option.label}
                  />
                  <span>
                    <strong>{option.label}</strong>
                    <small>{option.description}</small>
                  </span>
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>
      </section>
      <section className="ms-create-agent-form__section">
        <fieldset className="ms-create-agent-form__fieldset">
          <legend>{t('agents.create.runtime')}</legend>
          <p>{t('agents.create.runtimeDescription')}</p>
          <div className="ms-create-agent-provider-list">
            {providerOptions.providers.map((option) => {
              const posture = getProviderOptionPosture(option);

              return (
                <label className="ms-create-agent-provider" key={option.providerId}>
                  <input
                    defaultChecked={option.providerId === selectedProviderId}
                    name="agentProvider"
                    type="radio"
                    value={option.providerId}
                  />
                  <span>
                    <strong>{option.label}</strong>
                    <small>{posture.detail}</small>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <details className="ms-create-agent-advanced">
          <summary>
            <span>{t('agents.create.advanced')}</span>
            <small>{t('agents.create.advancedDescription')}</small>
          </summary>
          <div className="ms-create-agent-advanced__body">
            <label className="ms-create-agent-row">
              <span className="ms-create-agent-row__label">{t('agents.create.model')}</span>
              <select defaultValue={agent?.model ?? 'provider-default'} name="agentModel">
                {agentModelOptionsForCreateAgent(providerOptions, agent).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="ms-create-agent-row__meta">{t('agents.create.modelDescription')}</span>
            </label>
          </div>
        </details>
      </section>
    </>
  );
}

function AgentConfigPanelIcon({ direction }: { direction: 'collapse' | 'expand' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M19 4.5v15" />
      {direction === 'collapse' ? <path d="m10 7 5 5-5 5" /> : <path d="m14 7-5 5 5 5" />}
    </svg>
  );
}

function pickLatestConversationsByAgent(conversations: AgentConversationRecord[]) {
  return conversations.reduce<Partial<Record<AgentId, AgentConversationRecord>>>((latest, conversation) => {
    if (!isAgentId(conversation.agentId)) {
      return latest;
    }

    if (!latest[conversation.agentId]) {
      latest[conversation.agentId] = conversation;
    }
    return latest;
  }, {});
}

function readConversationAttachments(value:unknown):Array<{filename:string;contentType:string;byteSize:number}>{
  if(!value||typeof value!=='object'||!('attachments' in value)||!Array.isArray(value.attachments))return [];
  return value.attachments.flatMap(item=>{
    if(!item||typeof item!=='object')return [];
    const descriptor=item as Record<string,unknown>;
    return typeof descriptor.filename==='string'&&typeof descriptor.contentType==='string'&&typeof descriptor.byteSize==='number'
      ?[{filename:descriptor.filename,contentType:descriptor.contentType,byteSize:descriptor.byteSize}]:[];
  });
}

export function mergeConversationMessagesWithTasks(
  messages: AgentConversationMessageRecord[],
  tasks: AgentTaskRecord[]
): ChatMessage[] {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const assistantTaskIds = new Set(
    messages.flatMap((message) => message.role === 'assistant' && message.taskId ? [message.taskId] : [])
  );

  return messages.flatMap((message): ChatMessage[] => {
      if (message.role !== 'user' && message.role !== 'assistant') {
        return [];
      }

      const task = message.taskId ? tasksById.get(message.taskId) : undefined;
      const chatMessage: ChatMessage = {
        id: message.id,
        author: message.role === 'user' ? 'user' : 'agent',
        body: message.content,
        metaKey: message.role === 'user' ? 'agents.message.meta.operator' : 'agents.message.meta.runtime',
        createdAt: message.createdAt,
        updatedAt: message.createdAt,
        taskId: message.role === 'assistant' ? message.taskId ?? undefined : undefined,
        taskStatus: message.role === 'assistant' ? task?.status : undefined,
        taskArtifacts: message.role === 'assistant' ? task?.artifacts ?? [] : undefined,
        taskResult: message.role === 'assistant' ? task?.result : undefined,
        taskStartedAt: message.role === 'assistant' ? task?.startedAt : undefined,
        taskCompletedAt: message.role === 'assistant' ? task?.completedAt : undefined,
        taskCheckedAt: message.role === 'assistant' ? task?.updatedAt : undefined,
        attachments: message.role === 'user' ? readConversationAttachments(message.metadata) : undefined
      };

      if (message.role !== 'user' || !message.taskId || assistantTaskIds.has(message.taskId) || !task) {
        return [chatMessage];
      }

      const artifacts = task.artifacts ?? [];
      const completedAnswer = task.status === 'completed'
        ? buildTaskResultDisplay(task.result, artifacts).answer
        : null;
      return [
        chatMessage,
        {
          id: `task-status-${task.id}`,
          author: 'agent',
          body: completedAnswer ?? formatTaskStatusMessage(task, artifacts, task.updatedAt),
          metaKey: metaKeyForTaskStatus(task.status),
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
          taskId: task.id,
          taskStatus: task.status,
          taskArtifacts: artifacts,
          taskResult: task.result,
          taskStartedAt: task.startedAt,
          taskCompletedAt: task.completedAt,
          taskCheckedAt: task.updatedAt
        }
      ];
    });
}

function isAgentId(value: string): value is AgentId {
  return Boolean(value.trim());
}

function agentProfileRecordToAgentProfile(profile: AgentProfileRecord): AgentProfile {
  const metadata = isRecord(profile.metadata) ? profile.metadata : {};
  const preferredProfileId = metadata.preferredProfileId;

  return {
    id: profile.id,
    name: profile.name,
    role: profile.role,
    roleTags: profile.roleTags,
    visibility: 'workspace',
    description: profile.description,
    model: profile.model,
    skills: profile.skills,
    skillTags: profile.skillTags,
    runtime: profile.providerLabel,
    agentProvider: profile.agentProvider,
    preferredProfileId: typeof preferredProfileId === 'string' ? preferredProfileId : undefined,
    runtimePreference: runtimePreferenceFromRecord(profile.runtimePreference),
    output: profile.expectedOutput,
    status: profile.status === 'ready' ? t('agents.status.ready') : profile.status,
    tone: toneFromRecord(profile.tone)
  };
}

export function shouldRefreshTaskMessage(
  message: Pick<ChatMessage, 'author' | 'taskId' | 'taskStatus' | 'taskResult'>
) {
  if (message.author !== 'agent' || !message.taskId) {
    return false;
  }

  if (!message.taskStatus || !isTerminalTaskStatus(message.taskStatus)) {
    return true;
  }

  return message.taskStatus === 'completed' && !message.taskResult;
}

export function isQueuedTaskMessage(message: Pick<ChatMessage, 'author' | 'taskId' | 'taskStatus'>) {
  return Boolean(
    message.author === 'agent' &&
    message.taskId &&
    message.taskStatus &&
    (message.taskStatus === 'pending' || message.taskStatus === 'claimed')
  );
}

function isCancellableTaskStatus(status: AgentTaskRecord['status']) {
  return status === 'pending' || status === 'claimed' || status === 'running' || status === 'cancel_requested';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function formatVisibleMessageBody(message: ChatMessage) {
  if (message.taskStatus === 'completed') {
    const display = buildTaskResultDisplay(message.taskResult, message.taskArtifacts ?? []);
    if (display.answer) {
      return display.answer;
    }
  }

  return message.body ?? (message.bodyKey ? t(message.bodyKey) : '');
}

type TaskResultDetail = {
  label: string;
  items: string[];
};

export function buildTaskResultDisplay(
  result: AgentTaskRecord['result'] | undefined,
  artifacts: NonNullable<AgentTaskRecord['artifacts']> = []
): {
  answer: string | null;
  details: TaskResultDetail[];
} {
  const answer = readResultText(result);
  const details: TaskResultDetail[] = readResultSections(result).map((section) => ({
    label: section.title,
    items: section.items
  }));
  const nextActions = readResultNextActions(result);
  if (nextActions.length > 0) {
    details.push({
      label: t('agents.runtime.nextActions'),
      items: nextActions
    });
  }

  const artifactItems = artifacts
    .slice(0, 3)
    .map((artifact) => formatArtifactDetail(artifact))
    .filter((item): item is string => Boolean(item));
  if (artifactItems.length > 0) {
    details.push({
      label: t('agents.runtime.artifacts'),
      items: artifactItems
    });
  }

  return { answer, details };
}

function TaskResultSummary({
  artifacts,
  result,
  taskId
}: {
  artifacts: NonNullable<AgentTaskRecord['artifacts']>;
  result?: AgentTaskRecord['result'];
  taskId: string;
}) {
  const display = buildTaskResultDisplay(result, artifacts);

  return (
    <div className="ms-agent-task-result">
      <details className="ms-agent-task-result__details">
        <summary>
          <span>{t('agents.runtime.executionDetails')}</span>
          <small>#{shortTaskId(taskId)}</small>
        </summary>
        {display.details.length > 0 ? (
          <div className="ms-agent-task-result__sections">
            {display.details.map((detail) => (
              <section className="ms-agent-task-result__section" key={detail.label}>
                <strong>{detail.label}</strong>
                <ul>
                  {detail.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <span className="ms-agent-task-result__empty">{t('agents.runtime.noExecutionDetails')}</span>
        )}
        <Link className="ms-agent-task-result__link" href="/squads">
          {t('agents.runtime.viewTaskQueue')} #{shortTaskId(taskId)}
        </Link>
      </details>
    </div>
  );
}

function formatArtifactDetail(artifact: NonNullable<AgentTaskRecord['artifacts']>[number]) {
  if (artifact.access.mode === 'external_url' && artifact.access.url) {
    return `${artifact.filename} · ${artifact.access.url}`;
  }

  if (artifact.access.mode === 'runtime_local_file' && artifact.access.localPath) {
    return `${artifact.filename} · ${artifact.access.localPath}`;
  }

  return artifact.filename;
}

function readResultText(result: AgentTaskRecord['result'] | undefined) {
  if (!result) {
    return null;
  }

  const displayText = result.displayText;
  if (typeof displayText === 'string' && displayText.trim()) {
    return displayText.trim();
  }

  const summary = result.summary;
  return typeof summary === 'string' && summary.trim() ? summary.trim() : null;
}

function readResultSections(result: AgentTaskRecord['result'] | undefined) {
  if (!result || !Array.isArray(result.sections)) {
    return [];
  }

  return result.sections
    .map((section) => {
      if (!isRecord(section)) {
        return null;
      }

      const title = typeof section.title === 'string' ? section.title.trim() : '';
      const items = Array.isArray(section.items)
        ? section.items.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
        : [];

      return title && items.length > 0 ? { title, items } : null;
    })
    .filter((section): section is { title: string; items: string[] } => Boolean(section));
}

function readResultNextActions(result: AgentTaskRecord['result'] | undefined) {
  if (!result || !Array.isArray(result.nextActions)) {
    return [];
  }

  return result.nextActions.filter((action): action is string => typeof action === 'string' && Boolean(action.trim()));
}

function runtimeTaskKindForAgent(agent: AgentProfile): AgentTaskRecord['kind'] {
  if (agent.runtimePreference === 'media_runtime') {
    return 'media_pipeline';
  }

  return 'local_cli_agent';
}

function runtimePreferenceForCreateAgent(runtime: string): AgentRuntimePreference {
  return runtime === 'server_workflow' ? 'server_workflow' : 'local_cli_agent';
}

function runtimePreferenceFromRecord(value: string): AgentRuntimePreference {
  if (value === 'media_runtime' || value === 'server_workflow') {
    return value;
  }

  return 'local_cli_agent';
}

function toneFromRecord(value: string): AgentProfile['tone'] {
  if (value === 'info' || value === 'warning') {
    return value;
  }

  return 'success';
}

function findAgentProviderOption(options: AgentProviderOptionsRecord, agentProvider: string) {
  return options.providers.find((option) => option.providerId === agentProvider);
}

type AgentProfilePayload = {
  name: string;
  role: string;
  roleTags: string[];
  description: string;
  skills: string;
  skillTags: string[];
  agentProvider: string;
  providerLabel: string;
  model: string;
  runtimePreference: AgentRuntimePreference;
  preferredProfileId?: string;
};

function buildAgentProfilePayload(
  formData: FormData,
  providerOptions: AgentProviderOptionsRecord,
  currentAgent?: AgentProfile
): AgentProfilePayload {
  const name = String(formData.get('agentName') ?? '').trim();
  const description = String(formData.get('agentDescription') ?? '').trim();
  const agentProvider = String(formData.get('agentProvider') ?? currentAgent?.agentProvider ?? defaultAgentProvider).trim();
  const agentModel = String(formData.get('agentModel') ?? currentAgent?.model ?? 'provider-default').trim();
  const selectedProvider = findAgentProviderOption(providerOptions, agentProvider);
  const selectedProfileId = selectedProvider?.defaultProfileId ?? currentAgent?.preferredProfileId;
  const selectedRoleTags = formData.getAll('agentRoles').map((value) => String(value).trim()).filter(Boolean);
  const selectedSkillTags = formData.getAll('agentSkills').map((value) => String(value).trim()).filter(Boolean);
  const skillTags =
    selectedSkillTags.length > 0
      ? selectedSkillTags
      : currentAgent?.skillTags.length
        ? currentAgent.skillTags
        : [
            t('agents.create.skillOption.topic'),
            t('agents.create.skillOption.script'),
            t('agents.create.skillOption.platform')
          ];
  const roleTags =
    selectedRoleTags.length > 0
      ? selectedRoleTags
      : currentAgent?.roleTags.length
        ? currentAgent.roleTags
        : inferRoleTagsFromSkills(skillTags);
  const role = roleTags.length > 0 ? roleTags.join(' / ') : t('agents.create.defaultRole');
  const skills = skillTags.length > 0 ? skillTags.join(' / ') : t('agents.create.defaultSkills');

  return {
    name,
    role,
    roleTags,
    description,
    skills,
    skillTags,
    agentProvider,
    providerLabel: agentProviderLabelForCreateAgent(providerOptions, agentProvider),
    model: agentModelLabelForCreateAgent(providerOptions, agentProvider, agentModel),
    runtimePreference: runtimePreferenceForCreateAgent(agentProvider),
    ...(selectedProfileId ? { preferredProfileId: selectedProfileId } : {})
  };
}

function buildAgentProfileMetadata(
  agentProvider: string,
  preferredProfileId: string | undefined,
  source: 'agent-chat-create-drawer' | 'agent-chat-edit-drawer'
) {
  return {
    source,
    preferredProviderId: agentProvider,
    ...(preferredProfileId ? { preferredProfileId } : {})
  };
}

export function buildWorkDraftFromMessages(agent: AgentProfile, messages: ChatMessage[]) {
  const latestUserMessage = [...messages].reverse().find((message) => message.author === 'user' && formatVisibleMessageBody(message).trim());
  const latestAgentMessage = [...messages].reverse().find((message) => message.author === 'agent' && formatVisibleMessageBody(message).trim());

  if (!latestUserMessage && !latestAgentMessage) {
    return null;
  }

  const userText = latestUserMessage ? formatVisibleMessageBody(latestUserMessage).trim() : '';
  const agentText = latestAgentMessage ? formatVisibleMessageBody(latestAgentMessage).trim() : '';
  const titleSource = userText || agentText || agent.name;
  const title = clampText(cleanTitle(titleSource), 80) || `${agent.name} ${t('agents.work.create.defaultTitle')}`;
  const sections = [
    `${t('agents.work.create.agent')}: ${agent.name} / ${agent.role}`,
    userText ? `${t('agents.work.create.userInput')}: ${userText}` : '',
    agentText ? `${t('agents.work.create.agentOutput')}: ${agentText}` : '',
    `${t('agents.work.create.expectedOutput')}: ${agent.output}`
  ].filter(Boolean);

  return {
    title,
    brief: clampText(sections.join('\n\n'), 3800)
  };
}

function cleanTitle(value: string) {
  return value
    .replace(/[#*_>`\n\r]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clampText(value: string, maxLength: number) {
  return value.length > maxLength ? value.slice(0, maxLength - 1).trimEnd() : value;
}

function agentProviderLabelForCreateAgent(options: AgentProviderOptionsRecord, agentProvider: string) {
  return findAgentProviderOption(options, agentProvider)?.label ?? t('agents.create.providerAuto');
}

function agentModelOptionsForCreateAgent(options: AgentProviderOptionsRecord, currentAgent?: AgentProfile) {
  const modelOptions = options.providers.flatMap((provider) =>
    provider.models.map((model) => ({
      value: model.id,
      label: model.label
    }))
  );
  const unique = new Map<string, { value: string; label: string }>();
  for (const option of [...modelOptions, ...agentModelOptions]) {
    unique.set(option.value, option);
  }
  if (currentAgent?.model && !unique.has(currentAgent.model)) {
    unique.set(currentAgent.model, { value: currentAgent.model, label: currentAgent.model });
  }
  return [...unique.values()];
}

function agentModelLabelForCreateAgent(
  options: AgentProviderOptionsRecord,
  agentProvider: string,
  agentModel: string
) {
  const providerModel = findAgentProviderOption(options, agentProvider)?.models.find(
    (option) => option.id === agentModel
  );
  if (providerModel) {
    return providerModel.label;
  }

  return agentModelOptions.find((option) => option.value === agentModel)?.label ?? t('agents.create.modelDefault');
}

type ProviderPosture = {
  label: string;
  shortStatus: string;
  detail: string;
  diagnostics: string[];
  tone: AgentProfile['tone'];
};

export function getAgentProviderPosture(
  agent: Pick<AgentProfile, 'agentProvider' | 'runtime' | 'runtimePreference'>,
  options: AgentProviderOptionsRecord
): ProviderPosture {
  if (agent.runtimePreference === 'server_workflow') {
    return {
      label: agent.runtime,
      shortStatus: t('agents.provider.server'),
      detail: t('agents.provider.serverDetail'),
      diagnostics: [],
      tone: 'success'
    };
  }

  const provider = findAgentProviderOption(options, agent.agentProvider);
  if (!provider) {
    return {
      label: agent.runtime || agent.agentProvider,
      shortStatus: t('agents.provider.unknown'),
      detail: t('agents.provider.unknownDetail'),
      diagnostics: [t('agents.provider.diagnostic.unknownProvider')],
      tone: 'warning'
    };
  }

  return {
    label: provider.label,
    ...getProviderOptionPosture(provider)
  };
}

export function getProviderOptionPosture(
  provider: AgentProviderOptionsRecord['providers'][number]
): Omit<ProviderPosture, 'label'> {
  const profileCount = provider.profiles.filter((profile) => profile.enabled).length;
  const runtimeCount = provider.runtimeIds.length;

  if (!provider.configured) {
    return {
      shortStatus: t('agents.provider.unconfigured'),
      detail: t('agents.provider.unconfiguredDetail'),
      diagnostics: [
        provider.runtimeIds.length === 0
          ? t('agents.provider.diagnostic.offlineRuntime')
          : t('agents.provider.diagnostic.missingProfile')
      ],
      tone: 'warning'
    };
  }

  if (profileCount > 0) {
    return {
      shortStatus: t('agents.provider.ready'),
      detail: `${profileCount} ${t('agents.provider.profileCount')} · ${runtimeCount} ${t('agents.provider.runtimeCount')}`,
      diagnostics: [],
      tone: 'success'
    };
  }

  if (runtimeCount > 0) {
    return {
      shortStatus: t('agents.provider.ready'),
      detail: `${runtimeCount} ${t('agents.provider.runtimeCount')} · ${t('agents.provider.defaultProfile')}`,
      diagnostics: [t('agents.provider.diagnostic.defaultProfile')],
      tone: 'success'
    };
  }

  return {
    shortStatus: t('agents.provider.unconfigured'),
    detail: t('agents.provider.unconfiguredDetail'),
    diagnostics: [t('agents.provider.diagnostic.offlineRuntime')],
    tone: 'warning'
  };
}

function inferRoleTagsFromSkills(skillTags: string[]) {
  const roleTags = new Set<string>();

  for (const skill of skillTags) {
    if (skill === t('agents.create.skillOption.topic') || skill === t('agents.create.skillOption.review')) {
      roleTags.add(t('agents.create.roleOption.editorial'));
    }
    if (skill === t('agents.create.skillOption.script') || skill === t('agents.create.skillOption.platform')) {
      roleTags.add(t('agents.create.roleOption.copywriting'));
    }
    if (skill === t('agents.create.skillOption.tts') || skill === t('agents.create.skillOption.video')) {
      roleTags.add(t('agents.create.roleOption.media'));
    }
    if (skill === t('agents.create.skillOption.publish')) {
      roleTags.add(t('agents.create.roleOption.publishing'));
    }
  }

  return Array.from(roleTags);
}

export function buildAgentChatTaskInput(agentId: AgentId, agent: AgentProfile, prompt: string) {
  return {
    prompt,
    brief: prompt,
    agentId,
    agentName: agent.name,
    agentRole: agent.role,
    agentRoleTags: agent.roleTags,
    agentSkills: agent.skillTags,
    instructions: agent.description,
    agentProvider: agent.runtime,
    preferredProviderId: agent.agentProvider,
    ...(agent.preferredProfileId ? { preferredProfileId: agent.preferredProfileId } : {}),
    agentModel: agent.model,
    expectedOutput: agent.output,
    source: 'agent-chat'
  };
}

function shortTaskId(taskId: string) {
  return taskId.slice(-6);
}

function isTerminalTaskStatus(status: AgentTaskRecord['status']) {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

export function metaKeyForTaskStatus(status: AgentTaskRecord['status']): MessageKey {
  if (status === 'pending' || status === 'claimed') {
    return 'agents.message.meta.queued';
  }

  if (status === 'failed' || status === 'cancelled') {
    return 'agents.message.meta.review';
  }

  return 'agents.message.meta.runtime';
}

function formatTaskCreatedMessage(task: AgentTaskRecord) {
  return `${t('agents.runtime.taskCreated')} #${shortTaskId(task.id)}，${t('agents.runtime.taskStatus')}：${formatTaskStatus(task.status)}。${formatTaskTime('agents.runtime.time.created', task.createdAt)}`;
}

export function formatTaskStatusMessage(
  task: TaskStatusLike,
  artifacts: NonNullable<AgentTaskRecord['artifacts']> = [],
  checkedAt?: string
) {
  if (task.status === 'completed') {
    return `${t('agents.runtime.taskCompleted')} #${shortTaskId(task.id)}。${formatArtifactCount(artifacts.length)}${formatTaskTime('agents.runtime.time.completed', task.completedAt ?? checkedAt)}`;
  }

  if (task.status === 'failed') {
    return `${t('agents.runtime.taskFailed')} #${shortTaskId(task.id)}${task.failureReason ? `：${task.failureReason}` : ''}。${formatTaskTime('agents.runtime.time.updated', task.completedAt ?? checkedAt)}`;
  }

  if (task.status === 'cancelled') {
    return `${t('agents.runtime.taskCancelled')} #${shortTaskId(task.id)}。${formatTaskTime('agents.runtime.time.updated', task.completedAt ?? checkedAt)}`;
  }

  const statusTime = task.startedAt ?? task.claimedAt ?? task.createdAt ?? checkedAt;
  return `${t('agents.runtime.taskCreated')} #${shortTaskId(task.id)}，${t('agents.runtime.taskStatus')}：${formatTaskStatus(task.status)}。${formatTaskTime(task.status === 'running' ? 'agents.runtime.time.started' : 'agents.runtime.time.updated', statusTime)}`;
}

function formatDiagnosticsHint(diagnostics: AgentTaskDiagnosticsRecord) {
  if (diagnostics.task.status !== 'pending' && diagnostics.task.status !== 'running') {
    return '';
  }

  const failedCapabilityCheck = diagnostics.checks.find(
    (check) => check.id === 'capability_available' && check.status === 'failed'
  );
  if (failedCapabilityCheck) {
    return `${t('agents.runtime.diagnosticHint')}：${failedCapabilityCheck.message}`;
  }

  const failedProviderCheck = diagnostics.checks.find(
    (check) => check.id === 'provider_configured' && check.status === 'failed'
  );
  if (failedProviderCheck) {
    return `${t('agents.runtime.diagnosticHint')}：${failedProviderCheck.message}`;
  }

  return '';
}

function formatArtifactCount(count: number) {
  if (count <= 0) {
    return t('agents.runtime.noArtifacts');
  }

  return `${t('agents.runtime.artifactsReady')} ${count}。`;
}

function formatTaskTime(labelKey: MessageKey, value: string | null | undefined) {
  const formatted = formatMessageTime(value);
  return formatted ? `${t(labelKey)}：${formatted}。` : '';
}

function formatMessageTime(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(date);
}

function formatTaskStatus(status: AgentTaskRecord['status']) {
  switch (status) {
    case 'pending':
      return t('agents.runtime.status.pending');
    case 'claimed':
      return t('agents.runtime.status.claimed');
    case 'running':
      return t('agents.runtime.status.running');
    case 'completed':
      return t('agents.runtime.status.completed');
    case 'failed':
      return t('agents.runtime.status.failed');
    case 'cancel_requested':
      return t('production.status.cancel_requested');
    case 'interrupted':
      return t('production.status.interrupted');
    case 'cancelled':
      return t('agents.runtime.status.cancelled');
  }
}
