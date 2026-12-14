export const runtimeSkillCapability = 'runtime_skill_packages_v1';
export const runtimeSkillSampleRecipe = 'runtime-skill-sample';

export const runtimeSkillCatalog = {
  'lemo-opuscar': {
    id: 'lemo-opuscar',
    name: 'Lemo-Opuscar',
    repository: 'lemomo-ai/lemo-opuscar',
    commit: '3a7132b996be0241c1ea0ab180d519f06e6f10b6',
    path: 'plugin/skills/lemo-opuscar'
  }
} as const;

export type RuntimeSkillId = keyof typeof runtimeSkillCatalog;

export function readRuntimeSkillMention(text: string) {
  const match = /(^|\s)@lemo-opuscar(?=\s|$)/i.exec(text);
  if (!match) return null;
  return { id: 'lemo-opuscar' as const, prompt: (text.slice(0, match.index) + match[1] + text.slice(match.index + match[0].length)).trim() };
}

export function isRuntimeSkillSampleRequest(prompt: string): boolean {
  const text = prompt.trim();
  const firstClause = text.split(/[，,。！？?!]/u, 1)[0];
  if (/^(?:请|先)?\s*(?:用|使用|做|制作|生成|渲染|剪|出)\s*(?:什么|哪|几种)/u.test(firstClause) ||
    /(?:需要|要)(?:准备|提供|多久|多长时间|哪些|什么)|(?:脚本|口播稿|分镜|文案|方案)$/u.test(firstClause) ||
    /\b(?:make|create|generate|render|produce)\s+(?:what|which)\b/iu.test(firstClause)) return false;
  const chinese = /^(?:(?:请|帮我|给我|麻烦你?|我想(?:让你)?|我要|先|直接|能帮我|能不能帮我|可以帮我)\s*)*(?:(?:使用|按照|根据|基于|用|按|把|将)[^。！？!?]*?)?(?:试做|制作|生成|渲染|做|剪|给我|出)[^。！？!?]*?(?:样片|小样|短片|视频|动画|演示片|成片)/u;
  const english = /^(?:(?:please|help me|i want you to|i'd like you to|can you help me|could you help me)\s+)*(?:(?:using|with)\s+[^.!?]*?)?\b(?:make|create|generate|render|produce)\b[^.!?]*?\b(?:sample|clip|video|animation|preview|short film)\b/iu;
  return chinese.test(text) || english.test(text);
}
