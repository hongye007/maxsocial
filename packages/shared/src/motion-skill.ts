import { builtinFilmThemes } from './film-theme.js';

// Built-in production Skill bundled at skills/maxsocial-motion. Pinned by a digest over every file, so the
// API and Runtime refuse to run a copy that differs from this release. Re-pin with
// `node scripts/pin-maxsocial-motion-skill.mjs` after editing the bundle.
export const motionSkillCapability = 'maxsocial_motion_skill_v1';
export const motionSkillSettingKey = 'maxsocialMotionSkill';
export const motionSkillRelease = {
  id: 'maxsocial-motion',
  name: 'MaxSocial Motion',
  nameZh: 'MaxSocial 动效制作',
  version: '1.0.0',
  bundleDigest: '42c4d6cbde6e24f324b420b11ea72a80a75ff01e3d1a4aa50b9b0063a15d19a2',
  entrySha256: '33bc36af3c47d45ecfd159cd211edc7a6c3332307c5d0ff6b2f0339a4c5b7142'
} as const;
/** Fields of creativeSkillChoiceSchema derived from the release so the shared selection path can carry it. */
export const motionSkillIdentity = {
  id: motionSkillRelease.id,
  skillVersionId: `builtin:${motionSkillRelease.id}@${motionSkillRelease.version}`,
  commit: motionSkillRelease.bundleDigest.slice(0, 40),
  entrySha256: motionSkillRelease.entrySha256
} as const;
export const motionSkillModes = ['constrained', 'open'] as const;
export type MotionSkillMode = typeof motionSkillModes[number];

/** Build output and local installs are never part of the release digest. */
export const motionSkillExcludedNames = ['node_modules', 'out', '.DS_Store', '.cache'] as const;

export function isMotionSkillChoice(choice: { id?: string; skillVersionId?: string } | undefined) {
  return choice?.id === motionSkillIdentity.id && choice.skillVersionId === motionSkillIdentity.skillVersionId;
}

/** Candidate in the same shape as installed creative Skills, so the copilot selection contract is unchanged. */
export function motionSkillCandidate() {
  return {
    ...motionSkillIdentity, name: motionSkillRelease.name, adapter: 'maxsocial-html' as const,
    description: 'MaxSocial 内置制作 Skill：基于纯 MIT HTML5 / Canvas2D / Three.js WebGL PBR 引擎，按口播时间编排电影级画面、瑞士极简排版、暗房一镜到底与 3D 高仿真道具。',
    capabilities: [{ id: 'product_film', description: 'High-taste HTML5/Canvas2D/WebGL film from verified media and timed captions', inputs: ['captions', 'media', 'theme'], outputs: ['html_film'] }],
    styles: builtinFilmThemes.map(theme => ({ id: theme.id, name: theme.name, description: theme.description })),
    source: { repository: 'hongye007/maxsocial-skills', commit: motionSkillIdentity.commit, id: motionSkillRelease.id }
  };
}
