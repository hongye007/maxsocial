// Built-in Skills vendored under skills/ from hongye007/maxsocial-skills.
// Update the commit and every changed SKILL.md hash together; API and Runtime refuse mismatched files.
export const skillRepository = { repository: 'hongye007/maxsocial-skills', commit: '2b067b29caefd65ee7453aa3abd216c617302b33' } as const;

export const builtinSkillReleases = {
  'website-research': { nameEn: 'Website Research', nameZh: '网站调研', version: '1.0.0', execution: 'runtime',
    sha256: 'cb0b9b4e1f06308f5129598ebcf01395738c9c82bf54fe14d031ea7d1820d97f', tags: ['调研', '官网', '真实素材'] },
  'video-direction': { nameEn: 'Video Direction', nameZh: '视频编导', version: '1.4.0', execution: 'runtime',
    sha256: '2af9989cc75d619fb9ebc4d4413458be0bbfb30104abc17ae0a3a4b82d26ca92', tags: ['编导', '脚本', '分镜', '观点口播'] },
  'image-post': { nameEn: 'Image Post', nameZh: '图文创作', version: '1.0.0', execution: 'reference_only',
    sha256: '3c8a8e51df03dc665221b3d4600d187b3f69a518fcbe71208332d5e348a52460', tags: ['图文', '轮播'] },
  'character-sheet': { nameEn: 'Character 3-View Sheet', nameZh: '人物三视图', version: '1.0.0', execution: 'runtime',
    sha256: '4dcfa326ae91f3ec55315ed7a76fc0c2d818281bf4762d93bef76aefbe6bfd89', tags: ['三视图', '角色设定', '风格参考'] },
  'motion-replicate': { nameEn: 'Motion Replicate', nameZh: '动作复刻', version: '1.0.0', execution: 'runtime',
    sha256: '020b0dd4a77e8d9a710d8e211dc3c546b8f325c82147d803c27a787c7d505eb5', tags: ['动作复刻', 'TARA v1.0', 'MiniMax H3'] },
  'video-upscale': { nameEn: 'Video 2K Upscale', nameZh: '视频 2K 超分', version: '1.0.0', execution: 'runtime',
    sha256: '53c61569cea1fd7b820e05981fb7ec92ee91e6413a8244e1142675b37ee04213', tags: ['2K 超分', '画质增强', '24fps'] },
  'portrait-cover-design': { nameEn: 'Portrait Cover Design', nameZh: '人物封面设计', version: '1.0.0', execution: 'reference_only',
    sha256: '0fe1775ea55a7ec658da9deb7b06df521f7dcf496c0a19a404b8cb03326bba4f', tags: ['人物封面', '杂志大片', '视觉切片', 'Zine 拼贴'] }
} as const;
export type BuiltinSkillId = keyof typeof builtinSkillReleases;
export const builtinSkillIds = Object.keys(builtinSkillReleases) as BuiltinSkillId[];

export function skillSourceUrl(id: BuiltinSkillId, file = 'SKILL.md') {
  return `https://github.com/${skillRepository.repository}/blob/${skillRepository.commit}/skills/${id}/${file}`;
}
