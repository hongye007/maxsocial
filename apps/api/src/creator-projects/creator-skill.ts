import {ConflictException} from '@nestjs/common';
import {productionRecipes,creationTemplateSkills,creationPresets,creationPresetSchema,nativeProductionMode,nativeProductionRecipeId} from '@maxsocial/shared';
import type {Prisma} from '@maxsocial/db';
import {canonicalDigest} from './creator-contract.js';
const trustedManifest={schemaVersion:'ms20.skill.v1',executor:'existing_recipe',recipe:productionRecipes[0],permissions:{tools:['recipe.render'],paidCalls:false,externalSend:false},outputs:['preview','final_video','script','sources','qa_report']};
export async function fixedSkillSelection(tx:Prisma.TransactionClient,workspaceId:string){
 const slug='builtin-github-trending-v2-recipe';
 const existing=await tx.skill.findUnique({where:{workspaceId_slug:{workspaceId,slug}}});
 if(existing&&existing.source!=='builtin_registry')throw new ConflictException('Reserved builtin Skill slug is occupied.');
 const skill=existing??await tx.skill.upsert({where:{workspaceId_slug:{workspaceId,slug}},create:{workspaceId,slug,name:'GitHub Trending V2',source:'builtin_registry',content:'Pinned trusted internal production recipe; no autonomous publishing.',tags:['video','builtin']},update:{}});
 if(skill.source!=='builtin_registry')throw new ConflictException('Reserved builtin Skill slug is occupied.');
 const manifestDigest=canonicalDigest(trustedManifest);
 const version=await tx.skillVersion.upsert({where:{skillId_version:{skillId:skill.id,version:'1.0.0'}},create:{workspaceId,skillId:skill.id,version:'1.0.0',manifest:trustedManifest,manifestDigest,trust:'approved_builtin'},update:{}});
 if(version.manifestDigest!==manifestDigest)throw new ConflictException('Installed builtin recipe manifest changed without a version change.');
 const template=await tx.template.upsert({where:{workspaceId_key:{workspaceId,key:'github-trending-v2'}},create:{workspaceId,skillId:skill.id,key:'github-trending-v2',name:'V2 locked project'},update:{}});
 const configuration={templateVersion:'v2',width:1440,height:1920,fps:30,language:'zh-CN'};
 const templateVersion=await tx.templateVersion.upsert({where:{templateId_version:{templateId:template.id,version:'v2'}},create:{workspaceId,templateId:template.id,skillVersionId:version.id,version:'v2',configuration,digest:canonicalDigest(configuration)},update:{}});
 if(templateVersion.digest!==canonicalDigest(configuration)||templateVersion.skillVersionId!==version.id)throw new ConflictException('Template pin differs from trusted registry.');
 return {skillVersionId:version.id,templateVersionId:templateVersion.id,manifestDigest,recipeId:'github-trending-video',recipeVersion:'1.0.0',templateVersion:'v2'};
}

export async function pinNativeLibrary(tx: Prisma.TransactionClient, workspaceId: string, selection: {
  templateId: string; imageVersionIds: string[]; missingMaterials: string[];
}) {
  const preset = creationPresetSchema.parse(selection.templateId);
  const mode = nativeProductionMode(preset);
  if (!mode) throw new ConflictException('This template needs a prepared project.');
  const entry = creationPresets[preset];
  const recommendedSkill = creationTemplateSkills[preset].skills[0];
  const slug = 'builtin-' + recommendedSkill;
  const skill = await tx.skill.upsert({ where: { workspaceId_slug: { workspaceId, slug } },
    create: { workspaceId, slug, name: recommendedSkill, source: 'builtin_registry',
      content: 'Trusted native creation workflow.', tags: ['builtin'] }, update: {} });
  if (skill.source !== 'builtin_registry') throw new ConflictException('Reserved builtin Skill slug is occupied.');
  const manifest = { executor: 'native_production', recipeId: nativeProductionRecipeId, recipeVersion: '1.0.0', skill: recommendedSkill };
  const manifestDigest = canonicalDigest(manifest);
  const skillVersion = await tx.skillVersion.upsert({ where: { skillId_version: { skillId: skill.id, version: '1.0.0' } },
    create: { workspaceId, skillId: skill.id, version: '1.0.0', manifest, manifestDigest, trust: 'approved_builtin' }, update: {} });
  const template = await tx.template.upsert({ where: { workspaceId_key: { workspaceId, key: preset } },
    create: { workspaceId, key: preset, name: entry.nameZh }, update: {} });
  const configuration = { preset, mode, width: 1080, height: 1350 };
  const digest = canonicalDigest(configuration);
  const templateVersion = await tx.templateVersion.upsert({ where: { templateId_version: { templateId: template.id, version: '1.1.0' } },
    create: { workspaceId, templateId: template.id, version: '1.1.0', configuration, digest }, update: {} });
  if (skillVersion.manifestDigest !== manifestDigest || templateVersion.digest !== digest || templateVersion.skillVersionId !== null) {
    throw new ConflictException('Installed library versions differ from the trusted registry.');
  }
  return { ...selection, skillVersionId: skillVersion.id, templateVersionId: templateVersion.id, manifestDigest,
    recipeId: nativeProductionRecipeId, recipeVersion: '1.0.0', templateVersion: templateVersion.version };
}
