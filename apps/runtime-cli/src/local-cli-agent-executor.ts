import { runControlledProcess, stopProcessTree, guardProcessTree } from './controlled-process.js';
import { spawn } from 'node:child_process';
import { basename, dirname } from 'node:path';
import { createInterface } from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import { isLocalCliProviderId, localCliModelPattern, localCliProviderIds, readLocalCliModels, type LocalCliProviderId } from '@maxsocial/shared';

import { discoverLocalCliProviders, findCommand } from './local-cli-discovery.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';
import {
  listAvailableExecutorProfiles,
  loadLocalProviderConfig,
  type LocalExecutorProfileEntry
} from './provider-config.js';
import type { AgentTask } from './runtime-client.js';

const defaultTimeoutMs = 30 * 60_000;

interface ProviderCommandOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
  adapter: 'codex-app-server' | 'local-cli-agent';
  threadId?: string;
  turnId?: string;
}

export async function retryReadOnlyTransport<T extends {exitCode:number;stderr:string}>(run:()=>Promise<T>,options:{
  signal?:AbortSignal;onRetry?:(attempt:number)=>Promise<unknown>;wait?:(ms:number)=>Promise<unknown>
}={}) {
  for(let attempt=0;;attempt++){
    options.signal?.throwIfAborted();
    const output=await run();
    if(output.exitCode===0||attempt>=2||!/tls handshake eof|failed to connect to websocket|ECONNRESET|ECONNREFUSED|ETIMEDOUT/i.test(output.stderr))return output;
    options.signal?.throwIfAborted();
    await options.onRetry?.(attempt+1);
    await (options.wait??(ms=>delay(ms,undefined,{signal:options.signal})))(1000*(attempt+1));
  }
}

interface CodexPendingResponse {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
}

type CodexProgressItem = {
  type: string;
  phase?: string;
  startedAtMs?: number;
  text: string;
};

export async function executeLocalCliAgentTask(
  task: AgentTask,
  options: RuntimeExecutionOptions = {}
): Promise<RuntimeExecutionResult> {
  if (task.kind !== 'local_cli_agent') {
    throw new Error(`Unsupported local CLI agent task kind: ${task.kind}`);
  }

  const providerConfig = await loadLocalProviderConfig();
  const availableProfiles = listAvailableExecutorProfiles(providerConfig);
  const discoveredProviders = discoverLocalCliProviders().filter((provider) => provider.configured);
  const selectedProfile = selectExecutorProfile(task.input, availableProfiles);
  const providerId =
    selectedProfile?.providerId ?? selectProvider(task.input, discoveredProviders.map((provider) => provider.providerId));
  const provider = discoveredProviders.find((item) => item.providerId === providerId);
  const binaryPath = resolveProfileBinaryPath(selectedProfile) ?? provider?.binaryPath;
  if (!providerId || !binaryPath) {
    throw new Error(`No local CLI executor is available for ${providerId ?? 'local_cli_agent'}.`);
  }

  const prompt = options.agentSkill
    ? `$${options.agentSkill.name}\nRead and follow the bundled Skill at ${options.agentSkill.path}.\n\n${buildPrompt(task.input)}`
    : buildPrompt(task.input);
  const realEnabled = isRealCliAgentEnabled();
  const fixedArgs = selectedProfile?.fixedArgs ?? [];
  const model = resolveCliModel(providerId, task.input, fixedArgs);
  const commandPreview = buildCommandPreview(providerId, binaryPath, fixedArgs, model);
  await options.onEvent?.({
    level: 'info',
    message: `Local CLI agent ${providerId} starting.`,
    metadata: {
      provider: providerId,
      executorProfileId: selectedProfile?.id ?? null,
      model,
      dryRun: !realEnabled
    }
  });
  const output = realEnabled
    ? await (options.readOnlyAgent&&providerId==='codex_cli'
      ? retryReadOnlyTransport(()=>executeProviderCommand(providerId,binaryPath,prompt,fixedArgs,model,task.input,options),{
        signal:options.signal,onRetry:attempt=>Promise.resolve(options.onEvent?.({level:'warning',message:`只读 Agent 连接中断，正在重新连接（${attempt}/2）。`,metadata:{provider:providerId,kind:'transport_retry',attempt}}))
      })
      : executeProviderCommand(providerId, binaryPath, prompt, fixedArgs, model, task.input, options))
    : {
        stdout: createDryRunOutput(providerId, prompt, selectedProfile, model),
        stderr: '',
        exitCode: 0,
        adapter: 'local-cli-agent' as const
      };
  if (realEnabled && output.exitCode !== 0) {
    throw new Error(output.stderr || `${providerId} exited with code ${output.exitCode}.`);
  }
  await options.onEvent?.({
    level: 'info',
    message: `Local CLI agent ${providerId} completed.`,
    metadata: {
      provider: providerId,
      executorProfileId: selectedProfile?.id ?? null,
      exitCode: output.exitCode
    }
  });
  const displayText = output.stdout.trim() || `${providerId} completed without text output.`;
  const report = {
    taskId: task.id,
    provider: providerId,
    adapter: output.adapter,
    executorProfileId: selectedProfile?.id ?? null,
    executorProfileName: selectedProfile?.displayName ?? null,
    model,
    dryRun: !realEnabled,
    realEnabled,
    commandPreview,
    version: provider?.version ?? null,
    promptChars: prompt.length,
    stdout: truncate(output.stdout),
    stderr: truncate(output.stderr),
    exitCode: output.exitCode,
    threadId: output.threadId ?? null,
    turnId: output.turnId ?? null,
    completedAt: new Date().toISOString()
  };
  const serializedReport = JSON.stringify(report);

  return {
    eventMessage: realEnabled
      ? `Local CLI agent ${providerId} completed.`
      : `Local CLI agent ${providerId} dry-run completed.`,
    artifact: {
      kind: 'report',
      filename: `${providerId}-agent-response.json`,
      contentType: 'application/json',
      byteSize: Buffer.byteLength(serializedReport),
      metadata: {
        provider: providerId,
        adapter: output.adapter,
        executorProfileId: selectedProfile?.id ?? null,
        model,
        dryRun: !realEnabled,
        realEnabled,
        version: provider?.version ?? null
      }
    },
    result: {
      summary: realEnabled ? `${providerId} generated a response.` : `${providerId} dry-run ready.`,
      displayText,
      sections: [
        {
          title: realEnabled ? 'CLI 输出' : '本机 CLI 执行计划',
          items: realEnabled
            ? [displayText]
            : [
                `已发现 ${providerId}，但真实执行已被显式关闭。`,
                '移除 MAXSOCIAL_LOCAL_CLI_REAL_AGENT_ENABLED=false 后，runtime 会默认调用本机 CLI 的非交互入口。'
              ]
        }
      ],
      nextActions: realEnabled
        ? ['检查 CLI 输出是否可进入内容项目。', '需要媒体资产时再交给媒体制作智能体。']
        : ['确认要使用的默认 CLI executor。', '移除关闭开关后重启 runtime daemon。'],
      report
    }
  };
}

function isRealCliAgentEnabled() {
  return process.env.MAXSOCIAL_LOCAL_CLI_REAL_AGENT_ENABLED !== 'false';
}

function selectProvider(input: Record<string, unknown>, availableProviderIds: LocalCliProviderId[]) {
  const requestedProvider = readRequestedProvider(input);
  if (isLocalCliProviderId(requestedProvider)) {
    return availableProviderIds.includes(requestedProvider) ? requestedProvider : undefined;
  }

  return localCliProviderIds.find((providerId) => availableProviderIds.includes(providerId));
}

function selectExecutorProfile(
  input: Record<string, unknown>,
  profiles: LocalExecutorProfileEntry[]
): LocalExecutorProfileEntry | undefined {
  const requestedProfileId = readString(input.executorProfileId) ?? readString(input.runtimeProfileId);
  if (requestedProfileId) {
    const profile = profiles.find((item) => item.id === requestedProfileId);
    if (!profile) {
      throw new Error(`Executor profile ${requestedProfileId} is not available on this runtime.`);
    }
    return profile;
  }

  const requestedProvider = readRequestedProvider(input);
  if (isLocalCliProviderId(requestedProvider)) {
    return profiles.find((profile) => profile.providerId === requestedProvider);
  }

  return profiles.find((profile) => profile.isDefault) ?? profiles[0];
}

function readRequestedProvider(input: Record<string, unknown>) {
  return [input.preferredProviderId, input.preferredProvider, input.providerId, input.agentProviderId]
    .map(readString).find(isLocalCliProviderId);
}

function resolveProfileBinaryPath(profile: LocalExecutorProfileEntry | undefined) {
  if (!profile) {
    return undefined;
  }
  return profile.commandPath ?? findCommand(profile.commandName, process.env.PATH);
}

function buildPrompt(input: Record<string, unknown>) {
  const agentName = readString(input.agentName) ?? 'MaxSocial 智能体';
  const prompt = readString(input.prompt) ?? readString(input.brief) ?? readString(input.text) ?? '';
  const rolePrompt = readString(input.instructions) ?? defaultAgentInstructions(readString(input.agentId), agentName);
  const outputContract = readOutputContract(input);
  const conversationContext = readConversationContext(input.conversationContext);
  const localAttachments = readLocalAttachments(input.localAttachments);

  if (!prompt) {
    throw new Error('local_cli_agent task input requires prompt, brief, or text.');
  }

  return [
    `你是 MaxSocial 的${agentName}。`,
    rolePrompt,
    runtimeSafetyInstructions(),
    outputContractInstructions(outputContract),
    conversationContext.length > 0
      ? [
          '',
          `最近对话上下文（显式带入，最多 ${conversationContext.length} 条，仅供延续当前对话）：`,
          ...conversationContext.map((message) => `${formatConversationRole(message.role)}：${message.content}`)
        ].join('\n')
      : '',
    localAttachments.length > 0
      ? [
          '',
          '本地附件（已下载到当前工作目录，请按用户请求读取分析）：',
          ...localAttachments.map(
            (attachment) =>
              `- ${attachment.relativePath}（${attachment.contentType}，${formatByteSize(attachment.byteSize)}）`
          )
        ].join('\n')
      : '',
    '',
    '当前用户输入：',
    prompt
  ].filter((line) => line !== '').join('\n');
}

function readLocalAttachments(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    const record = asRecord(item);
    const relativePath = readString(record.relativePath);
    const contentType = readString(record.contentType);
    const byteSize = readNumber(record.byteSize);
    if (!relativePath || !contentType || byteSize === undefined || byteSize < 0) {
      return [];
    }

    return [{ relativePath, contentType, byteSize }];
  });
}

function formatByteSize(byteSize: number) {
  if (byteSize < 1024) {
    return `${byteSize} B`;
  }
  return `${Math.max(1, Math.round(byteSize / 1024))} KB`;
}

function readConversationContext(value: unknown): Array<{ role: string; content: string }> {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .flatMap((item) => {
      const record = asRecord(item);
      const role = readString(record.role);
      const content = readString(record.content);
      if (!role || !content) {
        return [];
      }

      return [
        {
          role,
          content: truncate(content, 2000)
        }
      ];
    })
    .slice(-8);
}

function formatConversationRole(role: string) {
  if (role === 'user') {
    return '用户';
  }

  if (role === 'assistant') {
    return '智能体';
  }

  return '系统';
}

type LocalCliOutputContract = 'natural_chat' | 'structured_work' | 'content_draft' | 'review' | 'project_json';

function readOutputContract(input: Record<string, unknown>): LocalCliOutputContract {
  const explicit = readString(input.outputContract) ?? readString(input.responseMode);
  if (isOutputContract(explicit)) {
    return explicit;
  }

  return 'natural_chat';
}

function defaultAgentInstructions(agentId: string | undefined, agentName: string) {
  switch (agentId) {
    case 'chiefEditor':
      return [
        '你的职责是帮助用户完成社媒选题、内容策略、文案方向和发布前判断。',
        '像一个资深内容同事一样工作：简洁、直接、重视可执行性。'
      ].join('\n');
    case 'creator':
      return [
        '你的职责是把用户的内容目标转成可发布的文案、脚本、标题和平台变体。',
        '优先给出能直接使用的内容，不要把过程解释得过长。'
      ].join('\n');
    case 'mediaProducer':
      return [
        '你的职责是把内容需求拆成语音、画面、素材和视频制作步骤。',
        '需要媒体资产时，明确列出素材、脚本和制作输入。'
      ].join('\n');
    case 'publisher':
      return [
        '你的职责是检查发布准备、平台适配、风险点和确认动作。',
        '高风险发布动作需要明确提醒用户确认。'
      ].join('\n');
    default:
      return `你的职责是作为 ${agentName} 帮助用户推进社媒运营工作。回复要简洁、具体、可执行。`;
  }
}

function runtimeSafetyInstructions() {
  return [
    '用户正在通过 MaxSocial 本地 Runtime 和你交互。',
    '只输出最终回复。',
    '使用 Markdown 排版，标题、段落和列表之间保留空行。除非展示真正的代码，否则不要用代码围栏包裹口播、文案或帖子。',
    '可以根据用户请求读取附件、访问网络、执行本机命令，并在当前工作目录中创建或修改文件。',
    '不要泄露凭据；涉及删除、对外发布、付费或其他不可逆操作时，先向用户明确确认。',
    '用户用中文时，请用中文回复。'
  ].join('\n');
}

function outputContractInstructions(contract: LocalCliOutputContract) {
  switch (contract) {
    case 'project_json':
      return '按项目指令只返回 JSON。依据提供的项目证据撰写内容，勿修改文件或执行与读取所附参考图无关的工具。';
    case 'structured_work':
      return '这是一个明确的工作请求。请用中文回答，结构包括：结论、建议、下一步。';
    case 'content_draft':
      return '这是一个内容创作请求。请直接输出可使用的成稿；必要时附上标题、正文、口播或分镜，不要输出泛泛分析。';
    case 'review':
      return '这是一个检查/审核请求。请按问题、风险、修改建议组织回复，优先指出会影响发布质量的事项。';
    case 'natural_chat':
      return [
        '用户正在直接和你对话。请自然回复用户。',
        '如果用户只是问候，简短欢迎并引导他说出账号、平台、主题或想完成的内容工作。',
        '如果用户提出明确工作请求，直接给出可执行结果；只有任务确实需要时再使用结构化小标题。'
      ].join('\n');
  }
}

function isOutputContract(value: string | undefined): value is LocalCliOutputContract {
  return value === 'natural_chat' || value === 'structured_work' || value === 'content_draft' || value === 'review' || value === 'project_json';
}

const profileModelFlags: Record<LocalCliProviderId, RegExp> = {
  codex_cli: /^(?:-m|--model)(?:=|$)|^(?:-c|--config)(?:=|$)model=|^model=/,
  claude_cli: /^--model(?:=|$)/,
  opencode_cli: /^(?:-m|--model)(?:=|$)/,
  antigravity_cli: /^--model(?:=|$)/
};

/** Executor profile args win; otherwise use the workspace default model configured for this CLI. */
function resolveCliModel(providerId: LocalCliProviderId, input: Record<string, unknown>, fixedArgs: string[]) {
  const flag = profileModelFlags[providerId];
  if (fixedArgs.some((arg, index) => flag.test(arg) || (/^(?:-c|--config)$/.test(fixedArgs[index - 1] ?? '') && /^model=/.test(arg)))) {
    return null;
  }
  const model = readLocalCliModels(input.cliModels)[providerId];
  return model && localCliModelPattern.test(model) ? model : null;
}

function buildCommandPreview(providerId: LocalCliProviderId, binaryPath: string, fixedArgs: string[], model: string | null) {
  if (providerId === 'codex_cli') {
    return [binaryPath, 'app-server', ...fixedArgs, '--listen', 'stdio://', ...(model ? [`(thread model: ${model})`] : [])];
  }
  return [binaryPath, ...buildOneShotArgs(providerId, fixedArgs, model, '<prompt>')];
}

function buildOneShotArgs(
  providerId: Exclude<LocalCliProviderId, 'codex_cli'>,
  fixedArgs: string[],
  model: string | null,
  prompt: string,
  options?: RuntimeExecutionOptions
) {
  if (providerId === 'claude_cli') {
    return [
      '--print',
      '--permission-mode',
      'bypassPermissions',
      '--dangerously-skip-permissions',
      '--no-session-persistence',
      ...(model ? ['--model', model] : []),
      ...fixedArgs,
      prompt
    ];
  }

  if (providerId === 'antigravity_cli') {
    const modelArgs: string[] = model ? [`--model=${model}`] : [];
    for (let index = 0; index < fixedArgs.length; index++) {
      const [option, inlineValue] = fixedArgs[index].split('=', 2);
      const value = inlineValue ?? fixedArgs[++index];
      if (!value || !((option === '--model' && /^[\w][\w ./+-]{0,127}$/.test(value))
        || (option === '--effort' && /^(low|medium|high|xhigh|max)$/.test(value)))) {
        throw new Error('Antigravity CLI profiles support --model and --effort.');
      }
      modelArgs.push(`${option}=${value}`);
    }
    const hasEffort = modelArgs.some((arg) => arg.startsWith('--effort='));
    const effortArgs = hasEffort ? [] : ['--effort=medium'];
    const skillAuthoring = Boolean(options?.agentSkill && !options.readOnlyAgent);
    const visualRefs = options?.visualReferences ?? [];
    const needsTools = skillAuthoring || visualRefs.length > 0;
    const extraDirSet = new Set<string>();
    if (skillAuthoring && options?.agentSkill?.path) extraDirSet.add(dirname(options.agentSkill.path));
    for (const refPath of visualRefs) extraDirSet.add(dirname(refPath));
    const extraDirs = [...extraDirSet].flatMap((dir) => ['--add-dir', dir]);
    const finalPrompt = visualRefs.length
      ? `${prompt}\n\nAttached visual reference images (use read_file on each path before answering; do not modify any files):\n${visualRefs.map((refPath, index) => `${index + 1}. ${refPath}`).join('\n')}`
      : prompt;
    const settings = needsTools
      ? { agentMode: '', allowNonWorkspaceAccess: false, useG1Credits: false }
      : { agentMode: '', toolPermission: 'strict', allowNonWorkspaceAccess: false, useG1Credits: false };
    return [
      ...modelArgs,
      ...effortArgs,
      ...extraDirs,
      '--sandbox',
      ...(needsTools ? ['--dangerously-skip-permissions'] : []),
      '--settings',
      JSON.stringify(settings),
      '--disable-slash-commands',
      '--output-format',
      'json',
      `--print-timeout=${Math.ceil(readTimeout() / 1000)}s`,
      `--print=${finalPrompt}`
    ];
  }

  return ['run', '--auto', '--pure', '--format', 'default', ...(model ? ['--model', model] : []), ...fixedArgs, prompt];
}

async function executeProviderCommand(
  providerId: LocalCliProviderId,
  binaryPath: string,
  prompt: string,
  fixedArgs: string[],
  model: string | null,
  input: Record<string, unknown>,
  options: RuntimeExecutionOptions
): Promise<ProviderCommandOutput> {
  if (providerId === 'codex_cli') {
    return executeCodexAppServerCommand(binaryPath, prompt, fixedArgs, model, input, options);
  }

  const timeout = readTimeout();
  // Claude Code reads the prompt as --print's own argument and lets --mcp-config swallow every later
  // non-option value, so a trailing prompt becomes the MCP config path. Keep the prompt first and
  // --mcp-config last.
  const args = options.readOnlyAgent && providerId === 'claude_cli'
    ? ['--print', prompt, '--permission-mode', 'plan', '--no-session-persistence', ...(model ? ['--model', model] : []), ...fixedArgs,
      '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}']
    : buildOneShotArgs(providerId, fixedArgs, model, prompt, options);
  if (options.readOnlyAgent && providerId !== 'claude_cli' && providerId !== 'antigravity_cli') {
    throw new Error('Read-only website research currently supports Codex, Claude Code, and Antigravity CLI.');
  }
  const maxAttempts = providerId === 'antigravity_cli' ? 3 : 1;
  for (let attempt = 1; ; attempt++) {
    let result: Awaited<ReturnType<typeof runControlledProcess>>;
    try {
      result = await runControlledProcess(binaryPath, args, {
        ...(providerId === 'antigravity_cli' || options.agentSkill ? { cwd: options.cwd } : {}),
        signal: options.signal,
        timeout,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...process.env,
          ...options.agentSkill?.env,
          MAXSOCIAL_LOCAL_CLI_AGENT: 'true'
        }
      });
    } catch (error) {
      const maybeError = error as { stdout?: string; stderr?: string; code?: number; message?: string };
      if (providerId === 'antigravity_cli') {
        options.signal?.throwIfAborted();
        const envelope = readAntigravityEnvelope(maybeError.stdout ?? '');
        const rawDetail = String(envelope.error ?? (maybeError.stderr || maybeError.message || ''));
        if (attempt < maxAttempts && isTransientAntigravityError(rawDetail)) {
          await options.onEvent?.({ level: 'warning', message: `Antigravity CLI 瞬时连接波动，正在自动重试（${attempt}/${maxAttempts - 1}）。` });
          await delay(2000 * attempt, undefined, { signal: options.signal });
          continue;
        }
        throw new Error(antigravityFailure(rawDetail, envelope));
      }
      return {
        stdout: maybeError.stdout ?? '',
        stderr: maybeError.stderr ?? maybeError.message ?? 'Local CLI command failed.',
        exitCode: typeof maybeError.code === 'number' ? maybeError.code : 1,
        adapter: 'local-cli-agent'
      };
    }

    if (providerId === 'antigravity_cli') {
      const envelope = readAntigravityEnvelope(result.stdout);
      const response = readString(envelope.response);
      if (envelope.status !== 'SUCCESS' || !response) {
        const rawDetail = String(envelope.error ?? result.stderr ?? '');
        if (attempt < maxAttempts && isTransientAntigravityError(rawDetail)) {
          await options.onEvent?.({ level: 'warning', message: `Antigravity CLI 瞬时响应异常，正在自动重试（${attempt}/${maxAttempts - 1}）。` });
          await delay(2000 * attempt, undefined, { signal: options.signal });
          continue;
        }
        throw new Error(antigravityFailure(rawDetail, envelope));
      }
      return { stdout: response, stderr: '', exitCode: 0, adapter: 'local-cli-agent' };
    }

    return { stdout: result.stdout, stderr: result.stderr, exitCode: 0, adapter: 'local-cli-agent' };
  }
}

function isTransientAntigravityError(detail: string) {
  return /failed to start conversation|empty conversation id|ECONNRESET|ECONNREFUSED|ETIMEDOUT|502|503|504|temporarily unavailable/i.test(detail);
}

function readAntigravityEnvelope(stdout: string) {
  try { return asRecord(JSON.parse(stdout)); } catch {
    const jsonLine = stdout.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line.startsWith('{')).at(-1);
    if (jsonLine) {
      try { return asRecord(JSON.parse(jsonLine)); } catch { /* fall through */ }
    }
    return {};
  }
}

function antigravityFailure(detail: unknown, envelope?: Record<string, unknown>) {
  const text = typeof detail === 'string' ? detail.trim() : '';
  if (/authenticat|(?:sign|log)[ -]?in|unauthorized|credentials|oauth/i.test(text)) {
    return 'Antigravity CLI requires local authentication. Run agy in a terminal and sign in, then retry.';
  }
  if (/timed? ?out|deadline/i.test(text)) return 'Antigravity CLI timed out.';
  if (/quota|rate.?limit|429|credits/i.test(text)) return 'Antigravity CLI quota or rate limit reached.';
  if (/unknown model|invalid model|model.*unavailable/i.test(text)) return 'The selected Antigravity CLI model is not available.';
  const denied = Array.isArray(envelope?.denied_actions)
    ? envelope.denied_actions.map((item) => readString(asRecord(item).action)).filter(Boolean)
    : [];
  if (denied.length) {
    return `Antigravity CLI denied tool permission (${denied.join(', ')}).`;
  }
  if (text) {
    const clean = text.replace(/https?:\/\/\S+/giu, '[url]').replace(/\/(?:Users|private|var|tmp|home|opt)\/[^\s"']+/gu, '[path]').replace(/\s+/gu, ' ').slice(0, 300);
    return `Antigravity CLI failed: ${clean}`;
  }
  return 'Antigravity CLI did not return a successful text response.';
}

async function executeCodexAppServerCommand(
  binaryPath: string,
  prompt: string,
  fixedArgs: string[],
  model: string | null,
  input: Record<string, unknown>,
  options: RuntimeExecutionOptions
): Promise<ProviderCommandOutput> {
  const timeout = readTimeout();
  const args = ['app-server', ...fixedArgs, ...(options.readOnlyAgent ? [
    '-c', 'features.shell_tool=false', '-c', 'features.unified_exec=false', '-c', 'features.apps=false',
    '-c', 'features.browser_use=false', '-c', 'features.computer_use=false', '-c', 'features.skill_mcp_dependency_install=false'
  ] : []), '--listen', 'stdio://'];
  const cwd = options.cwd ?? process.cwd();
  const visualReferences = options.visualReferences ?? [];
  options.signal?.throwIfAborted();
  const child = spawn(binaryPath, args, {
    detached: process.platform !== 'win32',
    cwd: options.agentSkill ? cwd : process.cwd(),
    env: {
      ...process.env,
      ...options.agentSkill?.env,
      MAXSOCIAL_LOCAL_CLI_AGENT: 'true'
    },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const stopGuard = guardProcessTree(child);
  child.once('close', stopGuard);
  const cancelChild = () => { void stopProcessTree(child); };
  options.signal?.addEventListener('abort', cancelChild, { once: true });
  child.once('close', () => options.signal?.removeEventListener('abort', cancelChild));
  const pending = new Map<number, CodexPendingResponse>();
  const outputDeltas: string[] = [];
  const completedOutputItems: string[] = [];
  const eventPromises: Array<Promise<void>> = [];
  const progressItems = new Map<string, CodexProgressItem>();
  let stderr = '';
  let nextRequestId = 1;
  let threadId: string | undefined;
  let turnId: string | undefined;
  let turnCompleted = false;
  let turnCompletionResolve: (() => void) | undefined;
  let turnCompletionReject: ((error: Error) => void) | undefined;
  let lastPlanStep = '';

  const exitPromise = new Promise<number>((resolve) => {
    child.once('close', (code) => {
      const exitCode = typeof code === 'number' ? code : 0;
      for (const response of pending.values()) {
        response.reject(new Error(`Codex app-server exited before responding with code ${exitCode}.`));
      }
      pending.clear();
      if (!turnCompleted) {
        turnCompletionReject?.(new Error(`Codex app-server exited before turn completion with code ${exitCode}.`));
      }
      resolve(exitCode);
    });
    child.once('error', (error) => {
      for (const response of pending.values()) {
        response.reject(error);
      }
      pending.clear();
      if (!turnCompleted) {
        turnCompletionReject?.(error);
      }
      resolve(1);
    });
  });
  const turnCompletionPromise = new Promise<void>((resolve, reject) => {
    turnCompletionResolve = resolve;
    turnCompletionReject = reject;
  });

  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });

  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return;
    }

    let message: Record<string, unknown>;
    try {
      message = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      stderr += `${trimmed}\n`;
      return;
    }

    const id = readNumber(message.id);
    if (id !== undefined) {
      const response = pending.get(id);
      if (!response) {
        const method = readString(message.method);
        if (method) {
          handleCodexServerRequest(id, method);
        }
        return;
      }
      pending.delete(id);
      const errorMessage = readJsonRpcError(message.error);
      if (errorMessage) {
        response.reject(new Error(errorMessage));
        return;
      }
      response.resolve(asRecord(message.result));
      return;
    }

    handleCodexNotification(message);
  });

  function emitEvent(event: Parameters<NonNullable<RuntimeExecutionOptions['onEvent']>>[0]) {
    if (!options.onEvent) {
      return;
    }
    eventPromises.push(Promise.resolve(options.onEvent(event)));
  }

  function sendRequest(method: string, params: Record<string, unknown> | undefined) {
    const id = nextRequestId;
    nextRequestId += 1;
    const request = { method, id, params };
    const response = new Promise<Record<string, unknown>>((resolve, reject) => {
      pending.set(id, { resolve, reject });
    });
    child.stdin.write(`${JSON.stringify(request)}\n`);
    return response;
  }

  function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
    let timeoutHandle: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(
        () => reject(new Error(`Codex app-server ${label} timed out after ${timeout}ms.`)),
        timeout
      );
    });

    return Promise.race([promise, timeoutPromise]).finally(() => {
      clearTimeout(timeoutHandle);
    });
  }

  async function stopCodexAppServer() {
    if (child.exitCode !== null || child.killed) {
      return;
    }

    child.stdin.end();
    await stopProcessTree(child);
    await Promise.race([
      exitPromise,
      new Promise<void>((resolve) => {
        setTimeout(resolve, 500);
      })
    ]);
  }

  function sendResponse(id: number, result: Record<string, unknown>) {
    child.stdin.write(`${JSON.stringify({ id, result })}\n`);
  }

  function sendErrorResponse(id: number, message: string) {
    child.stdin.write(`${JSON.stringify({ id, error: { message } })}\n`);
  }

  function handleCodexServerRequest(id: number, method: string) {
    emitEvent({
      level: 'warning',
      message: `Codex app-server requested ${method}; MaxSocial runtime declined it.`,
      metadata: {
        provider: 'codex_cli',
        adapter: 'codex-app-server',
        event: method
      }
    });

    if (method === 'item/commandExecution/requestApproval') {
      sendResponse(id, { decision: 'decline' });
      return;
    }

    if (method === 'item/fileChange/requestApproval') {
      sendResponse(id, { decision: 'decline' });
      return;
    }

    if (method === 'execCommandApproval' || method === 'applyPatchApproval') {
      sendResponse(id, { decision: 'denied' });
      return;
    }

    if (method === 'item/tool/requestUserInput') {
      sendResponse(id, { answers: {} });
      return;
    }

    sendErrorResponse(id, `MaxSocial runtime does not support Codex server request ${method}.`);
  }

  function handleCodexNotification(message: Record<string, unknown>) {
    const method = readString(message.method);
    const params = asRecord(message.params);

    if (method === 'thread/started') {
      const thread = asRecord(params.thread);
      threadId = readString(thread.id) ?? threadId;
      emitEvent({
        level: 'info',
        message: `Codex app-server thread started${threadId ? ` (${threadId})` : ''}.`,
        metadata: {
          provider: 'codex_cli',
          adapter: 'codex-app-server',
          event: method,
          threadId: threadId ?? null
        }
      });
      return;
    }

    if (method === 'turn/started') {
      const turn = asRecord(params.turn);
      turnId = readString(turn.id) ?? turnId;
      return;
    }

    if (method === 'turn/plan/updated') {
      const plan = Array.isArray(params.plan) ? params.plan.map(asRecord) : [];
      const activeStep =
        plan.find((step) => readString(step.status) === 'inProgress') ??
        [...plan].reverse().find((step) => readString(step.status) === 'completed');
      const stepText = sanitizeProgressText(readString(activeStep?.step) ?? '');
      if (stepText && stepText !== lastPlanStep) {
        lastPlanStep = stepText;
        emitProgressEvent({
          category: 'plan',
          kind: 'plan',
          status: readString(activeStep?.status) === 'completed' ? 'completed' : 'running',
          label: stepText,
          event: method
        });
      }
      return;
    }

    if (method === 'item/started') {
      const item = asRecord(params.item);
      const itemId = readString(item.id);
      const itemType = readString(item.type);
      if (!itemId || !itemType) {
        return;
      }

      progressItems.set(itemId, {
        type: itemType,
        phase: readString(item.phase),
        startedAtMs: readNumber(params.startedAtMs),
        text: ''
      });
      const toolProgress = createToolProgress(item, 'running');
      if (toolProgress) {
        emitProgressEvent({ ...toolProgress, itemId, event: method });
      }
      return;
    }

    if (method === 'item/agentMessage/delta') {
      const delta = readRawString(params.delta);
      if (delta === undefined || delta.length === 0) {
        return;
      }
      threadId = readString(params.threadId) ?? threadId;
      turnId = readString(params.turnId) ?? turnId;
      const itemId = readString(params.itemId);
      const progressItem = itemId ? progressItems.get(itemId) : undefined;
      if (progressItem?.phase === 'commentary') {
        progressItem.text += delta;
      } else {
        outputDeltas.push(delta);
      }
      return;
    }

    if (method === 'item/completed') {
      const item = asRecord(params.item);
      const itemId = readString(item.id);
      const itemType = readString(item.type);
      if (!itemId || !itemType) {
        return;
      }

      const tracked = progressItems.get(itemId);
      if (itemType === 'agentMessage' && (readString(item.phase) ?? tracked?.phase) === 'commentary') {
        const commentary = sanitizeProgressText(readString(item.text) ?? tracked?.text ?? '');
        if (commentary) {
          emitProgressEvent({
            category: 'commentary',
            kind: 'commentary',
            status: 'completed',
            label: commentary,
            itemId,
            event: method
          });
        }
      } else if (itemType === 'agentMessage') {
        const completedText = readRawString(item.text);
        if (completedText?.trim()) {
          completedOutputItems.push(completedText);
        }
      } else if (itemType === 'plan') {
        const planText = sanitizeProgressText(readString(item.text) ?? tracked?.text ?? '');
        if (planText) {
          emitProgressEvent({
            category: 'plan',
            kind: 'plan',
            status: 'completed',
            label: planText,
            itemId,
            event: method
          });
        }
      } else {
        const toolProgress = createToolProgress(item, normalizeCodexItemStatus(readString(item.status)));
        if (toolProgress) {
          const completedAtMs = readNumber(params.completedAtMs);
          emitProgressEvent({
            ...toolProgress,
            itemId,
            event: method,
            durationMs:
              readNumber(item.durationMs) ??
              (completedAtMs !== undefined && tracked?.startedAtMs !== undefined
                ? Math.max(0, completedAtMs - tracked.startedAtMs)
                : undefined)
          });
        }
      }
      progressItems.delete(itemId);
      return;
    }

    if (method === 'turn/completed') {
      const turn = asRecord(params.turn);
      threadId = readString(params.threadId) ?? threadId;
      turnId = readString(turn.id) ?? turnId;
      turnCompleted = true;
      if (readString(turn.status) === 'failed') {
        turnCompletionReject?.(new Error(readCodexAppServerError(turn, params)));
        return;
      }
      turnCompletionResolve?.();
      return;
    }

    if (method === 'error') {
      if (params.willRetry === true) {
        return;
      }
      turnCompletionReject?.(new Error(readCodexAppServerError(params, message)));
    }
  }

  function emitProgressEvent(input: {
    category: 'commentary' | 'plan' | 'tool';
    kind: string;
    status: 'running' | 'completed' | 'failed';
    label: string;
    event: string;
    itemId?: string;
    detail?: string;
    durationMs?: number;
  }) {
    emitEvent({
      level: input.status === 'failed' ? 'error' : 'info',
      message: input.label,
      metadata: {
        provider: 'codex_cli',
        adapter: 'codex-app-server',
        progress: true,
        category: input.category,
        kind: input.kind,
        status: input.status,
        label: input.label,
        event: input.event,
        itemId: input.itemId ?? null,
        ...(input.detail ? { detail: input.detail } : {}),
        ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {})
      }
    });
  }

  try {
    await withTimeout(sendRequest('initialize', {
      clientInfo: {
        name: 'maxsocial-runtime-cli',
        title: 'MaxSocial Runtime CLI',
        version: '0.1.0'
      },
      capabilities: {
        experimentalApi: true,
        requestAttestation: false
      }
    }), 'initialize');

    const existingThreadId = readExistingThreadId(input);
    const threadResponse = existingThreadId
      ? await withTimeout(sendRequest('thread/resume', {
          threadId: existingThreadId,
          cwd,
          approvalPolicy: 'never',
          sandbox: options.readOnlyAgent || visualReferences.length ? 'read-only' : 'danger-full-access',
          developerInstructions: readString(input.instructions) ?? null,
          ...(model ? { model } : {})
        }), 'thread/resume')
      : await withTimeout(sendRequest('thread/start', {
          cwd,
          approvalPolicy: 'never',
          sandbox: options.readOnlyAgent || visualReferences.length ? 'read-only' : 'danger-full-access',
          developerInstructions: readString(input.instructions) ?? null,
          ephemeral: true,
          ...(model ? { model } : {})
        }), 'thread/start');
    threadId = readThreadId(threadResponse) ?? existingThreadId;

    const shouldNameThread = Boolean(existingThreadId);
    const threadName = readString(input.threadName) ?? readString(input.title) ?? readString(input.agentName);
    if (threadId && threadName && shouldNameThread) {
      await withTimeout(sendRequest('thread/name/set', {
        threadId,
        name: `MaxSocial ${threadName}`
      }), 'thread/name/set');
    }

    if (!threadId) {
      throw new Error('Codex app-server did not return a thread id.');
    }

    const turnResponse = await withTimeout(sendRequest('turn/start', {
      threadId,
      input: [
        {
          type: 'text',
          text: prompt,
          text_elements: []
        },
        ...visualReferences.map(path => ({ type: 'localImage', path })),
        ...(options.agentSkill ? [{ type: 'skill', name: options.agentSkill.name, path: options.agentSkill.path }] : [])
      ],
      cwd,
      approvalPolicy: 'never',
      sandboxPolicy: options.readOnlyAgent || visualReferences.length ? { type: 'readOnly', networkAccess: false } : { type: 'dangerFullAccess' }
    }), 'turn/start');
    turnId = readTurnId(turnResponse) ?? turnId;

    if (!turnCompleted) {
      await withTimeout(turnCompletionPromise, 'turn completion');
    }
    await stopCodexAppServer();
    await Promise.all(eventPromises);

    return {
      stdout: completedOutputItems.length > 0 ? completedOutputItems.join('\n\n') : outputDeltas.join(''),
      stderr,
      exitCode: 0,
      adapter: 'codex-app-server',
      threadId,
      turnId
    };
  } catch (error) {
    await stopProcessTree(child);
    await Promise.allSettled(eventPromises);
    const message = error instanceof Error ? error.message : 'Codex app-server command failed.';
    return {
      stdout: completedOutputItems.length > 0 ? completedOutputItems.join('\n\n') : outputDeltas.join(''),
      stderr: truncateTail(`${stderr}${stderr ? '\n' : ''}${message}`),
      exitCode: 1,
      adapter: 'codex-app-server',
      threadId,
      turnId
    };
  }
}

function readExistingThreadId(input: Record<string, unknown>) {
  return readString(input.threadId) ?? readString(input.sessionId) ?? readString(input.priorSessionId);
}

function readThreadId(response: Record<string, unknown>) {
  const thread = asRecord(response.thread);
  return readString(thread.id) ?? readString(response.threadId);
}

function readTurnId(response: Record<string, unknown>) {
  const turn = asRecord(response.turn);
  return readString(turn.id) ?? readString(response.turnId);
}

function readCodexAppServerError(primary: Record<string, unknown>, fallback: Record<string, unknown>) {
  const nestedError = asRecord(primary.error);
  const raw =
    readString(nestedError.message) ??
    readString(primary.message) ??
    readString(fallback.message) ??
    'Codex app-server error.';
  try {
    const parsed = JSON.parse(raw) as unknown;
    const record = asRecord(parsed);
    const inner = asRecord(record.error);
    return readString(inner.message) ?? readString(record.message) ?? raw;
  } catch {
    return raw;
  }
}

function createToolProgress(
  item: Record<string, unknown>,
  status: 'running' | 'completed' | 'failed'
): {
  category: 'tool';
  kind: string;
  status: 'running' | 'completed' | 'failed';
  label: string;
  detail?: string;
} | null {
  const itemType = readString(item.type);
  if (itemType === 'commandExecution') {
    const actions = Array.isArray(item.commandActions) ? item.commandActions.map(asRecord) : [];
    const actionTypes = new Set(actions.map((action) => readString(action.type)));
    const names = actions
      .map((action) => readString(action.name) ?? readString(action.path))
      .filter((value): value is string => Boolean(value))
      .map((value) => basename(value))
      .filter(Boolean)
      .slice(0, 4);

    if (actionTypes.has('read')) {
      return {
        category: 'tool',
        kind: 'read',
        status,
        label: 'Read files',
        ...(names.length > 0 ? { detail: [...new Set(names)].join(', ') } : {})
      };
    }
    if (actionTypes.has('search')) {
      return { category: 'tool', kind: 'search', status, label: 'Searched files' };
    }
    if (actionTypes.has('listFiles')) {
      return { category: 'tool', kind: 'list', status, label: 'Listed files' };
    }
    return { category: 'tool', kind: 'command', status, label: 'Ran a local command' };
  }

  if (itemType === 'fileChange') {
    const changes = Array.isArray(item.changes) ? item.changes.map(asRecord) : [];
    const names = changes
      .map((change) => readString(change.path))
      .filter((value): value is string => Boolean(value))
      .map((value) => basename(value))
      .slice(0, 4);
    return {
      category: 'tool',
      kind: 'file_change',
      status,
      label: 'Updated files',
      ...(names.length > 0 ? { detail: [...new Set(names)].join(', ') } : {})
    };
  }

  if (itemType === 'mcpToolCall' || itemType === 'dynamicToolCall') {
    const tool = sanitizeProgressIdentifier(readString(item.tool) ?? 'tool');
    return {
      category: 'tool',
      kind: 'tool',
      status,
      label: 'Used a local tool',
      ...(tool ? { detail: tool } : {})
    };
  }

  if (itemType === 'webSearch') {
    return { category: 'tool', kind: 'web_search', status, label: 'Searched the web' };
  }

  if (itemType === 'imageView') {
    const path = readString(item.path);
    return {
      category: 'tool',
      kind: 'image_view',
      status,
      label: 'Inspected an image',
      ...(path ? { detail: basename(path) } : {})
    };
  }

  if (itemType === 'collabAgentToolCall' || itemType === 'subAgentActivity') {
    return { category: 'tool', kind: 'agent', status, label: 'Coordinated with another agent' };
  }

  return null;
}

function normalizeCodexItemStatus(value: string | undefined): 'running' | 'completed' | 'failed' {
  if (value === 'failed' || value === 'declined') {
    return 'failed';
  }
  return value === 'inProgress' ? 'running' : 'completed';
}

function sanitizeProgressIdentifier(value: string) {
  return value.replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 120);
}

function sanitizeProgressText(value: string) {
  const redacted = value
    .replace(/\b(?:mrt_|sk-|xox[baprs]-)[A-Za-z0-9._-]+/g, '[redacted]')
    .replace(
      /((?:api[_ -]?key|access[_ -]?token|token|secret|password|密钥|令牌|密码)\s*[:：=]?\s*)[^\s,，;；]+/gi,
      '$1[redacted]'
    );
  return truncate(redacted.trim(), 1200);
}

function readJsonRpcError(value: unknown) {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const error = value as Record<string, unknown>;
  return readString(error.message) ?? JSON.stringify(error);
}

function readNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function createDryRunOutput(
  providerId: LocalCliProviderId,
  prompt: string,
  profile: LocalExecutorProfileEntry | undefined,
  model: string | null
) {
  return [
    `已发现本机 ${providerId}，可以接管这类文本智能体任务。`,
    profile ? `已选用执行器配置：${profile.displayName} (${profile.id})。` : undefined,
    model ? `已选用模型：${model}。` : undefined,
    `任务摘要：${truncate(prompt, 600)}`,
    '当前显式关闭了本机 CLI 真实执行，因此没有真正调用 CLI 生成内容。'
  ].filter(Boolean).join('\n');
}

function readTimeout() {
  const value = Number(process.env.MAXSOCIAL_LOCAL_CLI_AGENT_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0 ? value : defaultTimeoutMs;
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function readRawString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function truncate(value: string, limit = 4000): string {
  return value.length > limit ? `${value.slice(0, limit)}...` : value;
}

function truncateTail(value: string, limit = 4000): string {
  return value.length > limit ? `...${value.slice(-limit)}` : value;
}
