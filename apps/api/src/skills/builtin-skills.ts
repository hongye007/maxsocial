// Built-in Skills vendored under skills/ from hongye007/maxsocial-skills (MIT, see skills/LICENSE).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { builtinSkillIds, builtinSkillReleases, skillRepository, skillSourceUrl, type BuiltinSkillId } from '@maxsocial/shared';

export function readBundledSkillFile(id: BuiltinSkillId, file: string) {
  return readFileSync(new URL(`../../../../skills/${id}/${file}`, import.meta.url), 'utf8');
}

function readSkill(id: BuiltinSkillId) {
  const content = readBundledSkillFile(id, 'SKILL.md');
  if (createHash('sha256').update(content).digest('hex') !== builtinSkillReleases[id].sha256) throw Error(`Built-in Skill ${id} hash mismatch.`);
  return content;
}

const modeFiles: Partial<Record<BuiltinSkillId, Array<[string, string]>>> = {
  'image-post': [['single-image', 'references/modes/single-image.md'], ['carousel', 'references/modes/carousel.md']]
};

export const builtinCreationSkills = builtinSkillIds.map(id => {
  const release = builtinSkillReleases[id];
  return {
    id, name: release.nameEn, nameZh: release.nameZh, tags: [...release.tags], revision: release.version,
    commit: skillRepository.commit, sha256: release.sha256, license: 'MIT', execution: release.execution,
    sourceUrl: skillSourceUrl(id),
    modes: (modeFiles[id] ?? []).map(([mode, file]) => ({ id: mode, url: skillSourceUrl(id, file) })),
    content: readSkill(id)
  };
});
