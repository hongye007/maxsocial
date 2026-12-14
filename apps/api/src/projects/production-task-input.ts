import type { Prisma } from '@maxsocial/db';
import { productionRecipes, type CreateProjectMediaTaskInput } from '@maxsocial/shared';
import { productionProviders } from './production-preflight.js';

// Single-work and batch production share the same versioned Runtime contract.
export function productionTaskInput(project: { id: string; title: string; brief: string | null; agentProfileId: string | null; stageMetadata?: Prisma.JsonValue | null; topic: { title: string } }, input: CreateProjectMediaTaskInput, requestDigest: string) {
  const recipe = input.recipe ? productionRecipes.find((entry) => entry.id === input.recipe?.id && entry.version === input.recipe.version) : null;
  const metadata = project.stageMetadata && typeof project.stageMetadata === 'object' && !Array.isArray(project.stageMetadata) ? project.stageMetadata : {};
  return {
    ...(metadata.feedback ? { feedback: metadata.feedback } : {}),
    source: 'content-project-media-task', requestDigest, projectId: project.id, projectTitle: project.title,
    ...(recipe && input.recipe ? { recipe: { ...recipe, preparedProjectDirectory: input.recipe.preparedProjectDirectory } } : {}),
    topicTitle: project.topic.title, brief: project.brief, agentId: input.agentId ?? project.agentProfileId ?? null,
    script: input.script, expectedOutput: input.output, preferredProviderId: productionProviders[input.kind],
    ...(typeof input.settings?.compositionPath === 'string' ? { compositionPath: input.settings.compositionPath.trim() } : {}),
    settings: input.settings ?? {}, stage: input.kind === 'voiceover' ? 'voiceover' : input.kind === 'render' ? 'preview' : 'final_media'
  };
}
