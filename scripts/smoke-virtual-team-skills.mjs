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

async function requestRaw(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null
  };
}

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Virtual Team Skills Smoke',
    email: `virtual-team-skills-${id}@example.com`,
    password,
    workspaceName: 'Virtual Team Skills Workspace'
  })
});
const headers = { authorization: `Bearer ${auth.token}` };

const editor = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Virtual Team Skills Editor',
    email: `virtual-team-skills-editor-${id}@example.com`,
    password,
    workspaceName: 'Virtual Team Skills Editor Workspace'
  })
});
const editorHeaders = { authorization: `Bearer ${editor.token}` };

await request(`/workspaces/${auth.workspaceId}/members`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email: `virtual-team-skills-editor-${id}@example.com`,
    role: 'editor'
  })
});

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Skill Smoke Telegram',
    connectionMode: 'manual',
    publishingMode: 'manual_package'
  })
});

const team = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}/virtual-team`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    name: 'Skill Smoke Team',
    description: 'Tests virtual employee skill binding.',
    styleGuide: 'Keep execution steps concrete.',
    roles: [
      {
        role: 'chief_editor',
        name: 'Chief Editor',
        instructions: 'Own angle, quality, and final review.',
        enabled: true
      },
      {
        role: 'visual_planner',
        name: 'Visual Planner',
        instructions: 'Plan motion and visual assets.',
        enabled: true
      }
    ]
  })
});

const chiefEditor = team.roles.find((role) => role.role === 'chief_editor');
if (!chiefEditor?.id) {
  throw new Error('virtual team did not include chief editor role');
}

console.log('created virtual team with virtual employees');

let skill = await request('/skills', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    name: 'Xiaohongshu Hook Playbook',
    slug: 'xiaohongshu-hook-playbook',
    description: 'A workspace skill for hook selection and review.',
    content:
      '# Xiaohongshu Hook Playbook\n\nUse a specific pain point, visible result, and compact opening line.',
    tags: ['copywriting', 'review']
  })
});

if (skill.slug !== 'xiaohongshu-hook-playbook') {
  throw new Error('created skill did not preserve requested slug');
}

console.log('created workspace skill');

const duplicateSkill = await requestRaw('/skills', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    name: 'Duplicate Xiaohongshu Hook Playbook',
    slug: 'xiaohongshu-hook-playbook',
    description: 'This duplicate slug should be rejected cleanly.',
    content: 'Duplicate skill content should not be accepted.',
    tags: ['copywriting']
  })
});

if (duplicateSkill.status !== 409) {
  throw new Error(`duplicate skill slug did not return conflict: ${duplicateSkill.status}`);
}

console.log('duplicate workspace skill slug returns conflict');

const skillDetail = await request(`/workspaces/${auth.workspaceId}/skills/${skill.id}`, { headers });
if (skillDetail.content !== skill.content || skillDetail.slug !== skill.slug) {
  throw new Error('workspace skill detail did not return full playbook content');
}

console.log('loaded workspace skill detail');

skill = await request(`/workspaces/${auth.workspaceId}/skills/${skill.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    name: 'Xiaohongshu Hook Playbook v2',
    description: 'Updated workspace skill for hook selection, review, and runtime execution.',
    content:
      '# Xiaohongshu Hook Playbook v2\n\nUse a specific pain point, visible result, proof, and compact opening line.',
    tags: ['copywriting', 'review', 'runtime']
  })
});

if (
  skill.name !== 'Xiaohongshu Hook Playbook v2' ||
  skill.slug !== 'xiaohongshu-hook-playbook' ||
  !skill.content.includes('proof') ||
  !skill.tags.includes('runtime')
) {
  throw new Error('updated workspace skill did not return the new playbook detail');
}

console.log('updated workspace skill playbook');

const skills = await request(`/workspaces/${auth.workspaceId}/skills`, { headers });
const listedSkill = skills.find((item) => item.id === skill.id);
if (
  !listedSkill ||
  listedSkill.content !== undefined ||
  listedSkill.name !== 'Xiaohongshu Hook Playbook v2' ||
  !listedSkill.tags.includes('runtime') ||
  listedSkill.roleBindingCount !== 0
) {
  throw new Error('workspace skill list did not include redacted skill summary');
}

console.log('listed workspace skills without returning full skill content');

const editorSkills = await request(`/workspaces/${auth.workspaceId}/skills`, { headers: editorHeaders });
const editorSkillSummary = editorSkills.find((item) => item.id === skill.id);
if (!editorSkillSummary || editorSkillSummary.content !== undefined) {
  throw new Error('editor should see only redacted skill summaries');
}

const editorSkillDetail = await requestRaw(`/workspaces/${auth.workspaceId}/skills/${skill.id}`, {
  headers: editorHeaders
});

if (editorSkillDetail.status !== 403) {
  throw new Error('editor could read full workspace skill content');
}

const editorSkillUpdate = await requestRaw(`/workspaces/${auth.workspaceId}/skills/${skill.id}`, {
  method: 'PATCH',
  headers: editorHeaders,
  body: JSON.stringify({
    content: 'Editor should not update playbook content.'
  })
});

if (editorSkillUpdate.status !== 403) {
  throw new Error('editor could update workspace skill content');
}

console.log('editor can list skill summaries but cannot read or update full playbooks');

const binding = await request(`/workspaces/${auth.workspaceId}/virtual-team-roles/${chiefEditor.id}/skills`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    skillIds: [skill.id]
  })
});

if (!binding.skills.some((item) => item.id === skill.id)) {
  throw new Error('virtual team role skill binding did not include created skill');
}

console.log('bound workspace skill to virtual employee');

const skillsAfterBinding = await request(`/workspaces/${auth.workspaceId}/skills`, { headers });
const boundSkillSummary = skillsAfterBinding.find((item) => item.id === skill.id);
if (boundSkillSummary?.roleBindingCount !== 1) {
  throw new Error('workspace skill summary did not expose virtual employee binding count');
}

console.log('workspace skill summary exposes virtual employee binding count');

const editorTaskCreate = await requestRaw('/agent-tasks', {
  method: 'POST',
  headers: editorHeaders,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    kind: 'mock_media_render',
    virtualTeamRoleId: chiefEditor.id,
    skillIds: [skill.id],
    input: {
      brief: 'Editor should not create skill-bound local runtime tasks.'
    }
  })
});

if (editorTaskCreate.status !== 403) {
  throw new Error('editor could create a skill-bound local runtime task');
}

console.log('editor cannot create skill-bound local runtime tasks');

const runtimeRegistration = await request('/agent-runtimes', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    name: 'Skill Bundle Runtime',
    provider: 'local-mock',
    capabilities: ['mock_media_render']
  })
});

const runtimeHeaders = { authorization: `Bearer ${runtimeRegistration.token}` };

const task = await request('/agent-tasks', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    kind: 'mock_media_render',
    virtualTeamRoleId: chiefEditor.id,
    skillIds: [skill.id],
    input: {
      brief: 'Run the chief editor with the bound hook playbook.',
      expectedOutput: 'mock-report.json'
    }
  })
});

if (task.input?.skillBundle?.skills?.[0]?.id !== skill.id) {
  throw new Error('created task did not include the selected skill bundle');
}

console.log('created skill-bound local runtime task');

const editorTasks = await request(`/workspaces/${auth.workspaceId}/agent-tasks`, { headers: editorHeaders });
const editorTask = editorTasks.find((item) => item.id === task.id);
if (
  !editorTask ||
  JSON.stringify(editorTask.input).includes('specific pain point') ||
  JSON.stringify(editorTask.input).includes('proof')
) {
  throw new Error('editor task list exposed full skill bundle content');
}

console.log('editor task list redacts full skill bundle content');

const claim = await request('/runtime/tasks/claim', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['mock_media_render'] })
});

if (
  claim.task?.id !== task.id ||
  claim.task.input?.virtualEmployee?.id !== chiefEditor.id ||
  claim.task.input?.skillBundle?.skills?.[0]?.content !== skill.content
) {
  throw new Error('claimed task did not include virtual employee and full skill bundle');
}

console.log('runtime claim includes virtual employee and skill bundle');

const reloaded = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}`, { headers });
const reloadedChiefEditor = reloaded.virtualTeam.roles.find((role) => role.role === 'chief_editor');
if (!reloadedChiefEditor.skills.some((item) => item.id === skill.id && item.slug === skill.slug)) {
  throw new Error('channel virtual team response did not include bound skill');
}

console.log('channel response includes virtual employee skill binding');
console.log('\nVirtual team skills smoke passed.');
