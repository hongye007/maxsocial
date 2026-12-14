import {
  apiRequest, listAgentTasks, listChannels, listContentProjects, listPublishJobs, type WorkspaceRecord
} from '../../lib/api/client';

export type AssistantAnswer = {
  text: string;
  link?: { href: string; label: string };
  skill?: boolean;
  packageManager?: boolean;
};

type Translate = (chinese: string, english: string) => string;

export async function runWorkspaceCommand(
  input: string,
  workspace: WorkspaceRecord,
  t: Translate
): Promise<AssistantAnswer> {
  const request = input.toLowerCase();
  const workspaceId = workspace.id;

  if (/^(?:请|帮我|麻烦)?\s*(?:重做|做一[期条个支]|制作[一这]|改稿|修改(?:口播|分镜)|render|rewrite|make a video)/.test(request)) {
    return {
      text: t('制作和改稿可在对应的作品对话里继续。', 'Continue production or revisions in the relevant work conversation.'),
      link: { href: '/projects', label: t('打开作品创作', 'Open creation') }
    };
  }

  const packageUrl = input.match(/https:\/\/github\.com\/[^\s，。<>]+/i)?.[0];
  if (packageUrl && /安装|接入|install/i.test(input)) {
    const result = await apiRequest<{ taskId: string }>(`/workspaces/${workspaceId}/skill-packages/install`, { method: 'POST', timeoutMs: 30000, body: { url: packageUrl.replace(/[）)]$/, '') } });
    return { text: t('已提交 Skill 安装。执行服务会分析用途、验证版本与依赖，并注册能力和关联资产。', 'Skill installation queued; the executor will inspect, verify and register its capabilities and assets.') + ` #${result.taskId.slice(-6)}`, packageManager: true };
  }
  if (/skill|技能|shotcraft|lemo[\s-]?opuscar/.test(request)) {
    return { text: t('Skill 安装与能力管理。提供公开 GitHub 仓库地址即可分析并安装。', 'Skill package manager. Provide a public GitHub repository to inspect and install.'), packageManager: true };
  }

  if (/设置|配置|偏好|settings?|preferences?|configure|(?:切换|更换|change|switch).*(?:cli|runtime)/.test(request)) {
    const section = /cli|runtime|设备|device|本机/.test(request) ? 'device'
      : /存储|storage|备份|backup/.test(request) ? 'storage'
      : /配音|生图|模型|tts|voice|model|image/.test(request) ? 'creation'
      : /渠道|channel|账号连接/.test(request) ? 'channels'
      : /日志|audit|logs?\b/.test(request) ? 'system-logs'
      : /系统|system|邮件|email/.test(request) ? 'system' : 'personal';
    return {
      text: t('可以在设置里查看当前值并保存修改。', 'Open settings to review current values and save changes.'),
      link: { href: `/settings#${section}`, label: t('打开设置', 'Open settings') }
    };
  }

  if (/发布|排期|publish|scheduled/.test(request)) {
    const jobs = await listPublishJobs(workspaceId);
    const count = (status: typeof jobs[number]['status']) => jobs.filter(job => job.status === status).length;
    return {
      text: t(
        `当前工作区有 ${count('scheduled')} 条待发布、${count('publishing')} 条发布中、${count('published')} 条已发布、${count('failed')} 条发布失败。`,
        `This workspace has ${count('scheduled')} scheduled, ${count('publishing')} publishing, ${count('published')} published and ${count('failed')} failed jobs.`
      ),
      link: { href: '/publishing', label: t('查看发布记录', 'View publishing') }
    };
  }

  if (/生产任务|队列|tasks?\b|queue/.test(request)) {
    const tasks = await listAgentTasks(workspaceId);
    const count = (...statuses: Array<typeof tasks[number]['status']>) => tasks.filter(task => statuses.includes(task.status)).length;
    return {
      text: t(
        `当前工作区有 ${count('pending')} 个排队任务、${count('claimed', 'running')} 个执行中任务、${count('failed')} 个失败任务。`,
        `This workspace has ${count('pending')} queued, ${count('claimed', 'running')} active and ${count('failed')} failed tasks.`
      ),
      link: { href: '/queue', label: t('查看生产任务', 'View production queue') }
    };
  }

  if (/渠道|channels?\b/.test(request)) {
    const channels = await listChannels(workspaceId);
    return {
      text: t(`当前工作区有 ${channels.length} 个渠道。`, `This workspace has ${channels.length} channels.`),
      link: { href: '/settings#channels', label: t('查看渠道', 'View channels') }
    };
  }

  if (/作品|项目|待审|works?\b|projects?\b|(?:in|pending) review/.test(request)) {
    const showArchived = /归档|archiv/.test(request);
    const projects = await listContentProjects(workspaceId, { includeArchived: showArchived });
    const active = projects.filter(project => project.status !== 'archived');
    const reviewing = active.filter(project => project.status === 'reviewing').length;
    const archived = projects.length - active.length;
    return {
      text: t(
        `当前工作区有 ${active.length} 个作品，其中 ${reviewing} 个待审。${showArchived ? `另有 ${archived} 个已归档作品。` : ''}`,
        `This workspace has ${active.length} works, with ${reviewing} in review.${showArchived ? ` There are also ${archived} archived works.` : ''}`
      ),
      link: { href: '/projects', label: t('查看创作列表', 'View creation list') }
    };
  }

  return {
    text: t(
      '我可以查工作区的作品、发布、任务和渠道，也可以打开设置或安装目录里的 Skill。',
      'I can check workspace works, publishing, tasks and channels, open settings, or install a catalog Skill.'
    )
  };
}
