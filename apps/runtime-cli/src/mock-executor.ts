import type { AgentArtifactInput, AgentTask } from './runtime-client.js';

export interface RuntimeExecutionResult {
  eventMessage: string;
  artifact: Omit<AgentArtifactInput, 'runId'> & {
    contentBase64?: string;
    localFilePath?: string;
  };
  artifacts?: Array<Omit<AgentArtifactInput, 'runId'> & { localFilePath?: string; contentBase64?: string }>;
  result: Record<string, unknown>;
}

export interface RuntimeExecutionEvent {
  level: 'info' | 'warning' | 'error';
  message: string;
  metadata?: Record<string, unknown>;
}

export interface RuntimeExecutionOptions {
  signal?: AbortSignal;
  cwd?: string;
  agentSkill?: { name: string; path: string; env: NodeJS.ProcessEnv };
  visualReferences?: readonly string[];
  readOnlyAgent?: boolean;
  workspaceTool?: (input:{callId:string;tool:import('@maxsocial/shared').WorkspaceAssistantTool}) => Promise<unknown>;
  workspaceInput?: (versionId:string) => Promise<Uint8Array>;
  reusableInput?: (versionId: string) => Promise<Uint8Array>;
  referenceInput?: (versionId: string) => Promise<Uint8Array>;
  mixedMaterial?: (versionId: string) => Promise<Uint8Array>;
  remotionVoice?: () => Promise<import('./mixed-source-video.js').MixedSourceVoice>;
  graphicIllustration?: (section: number) => Promise<Uint8Array>;
  remotionIllustration?: (section: number) => Promise<Uint8Array>;
  mixedVoice?: () => Promise<import("./mixed-source-video.js").MixedSourceVoice>;
  githubNarration?: () => Promise<import("./github-v2-narration.js").GithubNarration>;
  onEvent?: (event: RuntimeExecutionEvent) => Promise<void> | void;
}

export async function executeMockTask(task: AgentTask): Promise<RuntimeExecutionResult> {
  if (task.kind !== 'mock_media_render') {
    throw new Error(`Unsupported runtime task kind: ${task.kind}`);
  }

  const skillBundle = readSkillBundle(task.input);
  const virtualEmployee = readVirtualEmployee(task.input);
  const agentResult = createAgentResult(task.input);
  const report = {
    taskId: task.id,
    kind: task.kind,
    renderer: 'runtime-cli-mock',
    virtualEmployee,
    skillBundle,
    agentResult,
    input: task.input,
    completedAt: new Date().toISOString()
  };
  const serializedReport = JSON.stringify(report);

  return {
    eventMessage: 'Runtime generated a local agent response.',
    artifact: {
      kind: 'mock',
      filename: 'agent-response.json',
      contentType: 'application/json',
      byteSize: Buffer.byteLength(serializedReport),
      metadata: {
        renderer: 'runtime-cli-mock',
        agentId: agentResult.agentId,
        virtualTeamRoleId: virtualEmployee?.id ?? null,
        skillCount: skillBundle?.skills.length ?? 0
      }
    },
    result: {
      summary: agentResult.summary,
      displayText: agentResult.displayText,
      sections: agentResult.sections,
      nextActions: agentResult.nextActions,
      report
    }
  };
}

function createAgentResult(input: Record<string, unknown>) {
  const prompt = readString(input.prompt) ?? readString(input.brief) ?? readString(input.text) ?? '未提供具体输入';
  const agentId = readString(input.agentId) ?? 'chiefEditor';
  const agentName = readString(input.agentName) ?? '智能体';

  if (agentId === 'creator') {
    return {
      agentId,
      summary: '创作者已生成内容草稿。',
      displayText: `${agentName}已基于你的输入整理出一版可继续打磨的内容草稿。`,
      sections: [
        {
          title: '核心表达',
          items: [
            `围绕“${prompt}”先给出一个明确场景，再补充用户痛点和结果承诺。`,
            '内容语气建议保持直接、具体，避免泛泛讲功能。'
          ]
        },
        {
          title: '可用开头',
          items: [
            `如果你的团队正在处理“${prompt}”，先别急着加工具。`,
            '真正影响效率的，往往是选题、创作、审核和发布之间的交接。'
          ]
        }
      ],
      nextActions: ['把这版草稿送到内容项目继续生成平台变体。', '让主编检查选题角度是否足够清晰。']
    };
  }

  if (agentId === 'mediaProducer') {
    return {
      agentId,
      summary: '媒体制作已生成本机执行计划。',
      displayText: `${agentName}已把需求拆成语音、画面和合成三个本机任务阶段。`,
      sections: [
        {
          title: '媒体任务计划',
          items: [
            `旁白：用豆包语音生成“${prompt}”相关脚本音频。`,
            '画面：用 HyperFrames 渲染可复用的视频结构。',
            '合成：用 OpenMontage 或兼容工具组装音频、字幕和画面。'
          ]
        },
        {
          title: '当前状态',
          items: ['这次仍是本机 dry-run/结构化结果，不会直接消耗真实媒体额度。']
        }
      ],
      nextActions: ['配置豆包语音密钥后运行 voiceover 任务。', '准备 HyperFrames composition 后运行 render 任务。']
    };
  }

  if (agentId === 'publisher') {
    return {
      agentId,
      summary: '发布官已生成发布检查建议。',
      displayText: `${agentName}已把这次请求整理成发布前检查项。`,
      sections: [
        {
          title: '发布前检查',
          items: [
            `确认内容是否准确回应“${prompt}”。`,
            '确认目标平台、发布时间、素材文件和人工交接说明齐全。',
            '正式发布前需要一次显式确认，避免本机任务直接触发高风险动作。'
          ]
        }
      ],
      nextActions: ['进入发布页创建发布包。', '对自动发布渠道先运行 provider preflight。']
    };
  }

  return {
    agentId,
    summary: '主编已生成方向建议。',
    displayText: `${agentName}已把你的输入整理成一个可执行的内容方向。`,
    sections: [
      {
        title: '建议方向',
        items: [
          `围绕“${prompt}”先明确目标用户是谁、他们现在卡在哪里。`,
          '内容主线可以从问题切入，再展示工作流如何把选题、创作、媒体和发布拆开处理。',
          '结尾建议给出一个具体下一步，而不是泛泛强调平台能力。'
        ]
      },
      {
        title: '判断标准',
        items: ['选题是否足够具体。', '是否能在 30 秒内说明收益。', '是否能自然衔接到内容项目或媒体任务。']
      }
    ],
    nextActions: ['让创作者生成第一版文案。', '让媒体制作拆分语音和视频任务。']
  };
}

function readVirtualEmployee(input: Record<string, unknown>) {
  const value = input.virtualEmployee;
  if (!value || typeof value !== 'object') {
    return null;
  }

  const employee = value as Record<string, unknown>;
  return {
    id: typeof employee.id === 'string' ? employee.id : null,
    role: typeof employee.role === 'string' ? employee.role : null,
    name: typeof employee.name === 'string' ? employee.name : null
  };
}

function readSkillBundle(input: Record<string, unknown>) {
  const value = input.skillBundle;
  if (!value || typeof value !== 'object') {
    return null;
  }

  const bundle = value as Record<string, unknown>;
  const skills = Array.isArray(bundle.skills) ? bundle.skills : [];

  return {
    source: typeof bundle.source === 'string' ? bundle.source : 'workspace',
    skills: skills
      .filter((skill): skill is Record<string, unknown> => Boolean(skill) && typeof skill === 'object')
      .map((skill) => ({
        id: typeof skill.id === 'string' ? skill.id : null,
        slug: typeof skill.slug === 'string' ? skill.slug : null,
        name: typeof skill.name === 'string' ? skill.name : null
      }))
  };
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
