import { builtinFilmThemes, motionSkillIdentity, motionSkillRelease } from '@maxsocial/shared';
import { executeWorkspaceAssistant } from './workspace-assistant.js';
import { executeReferenceExtraction } from './reference-extraction.js';
import { executeCreativeSkillProduction } from './creative-skill-production.js';
import { executeMixedSourceVideo } from './mixed-source-video.js';
import { executeProjectCopilot } from './project-copilot.js';

import { executeNativeProduction } from './native-production.js';
import { executeNarrationAlignment } from './narration-alignment.js';
import { executePreparedProjectCheck } from './prepared-project-check.js';
import { executeGithubTrendingRecipe } from './github-trending-recipe.js';
import { executeDoubaoVoiceTask } from './doubao-voice-executor.js';
import { executeHtmlPlayerTask, executeOpinionProductionTask } from './html-player-executor.js';
import { executeHyperframesTask } from './hyperframes-executor.js';
import { executeLocalCliAgentTask } from './local-cli-agent-executor.js';
import { executeSkillPackage, installedTaskSkillOptions } from './skill-packages.js';
import { executeRuntimeSkill } from './runtime-skills.js';
import { executeMockTask, type RuntimeExecutionOptions, type RuntimeExecutionResult } from './mock-executor.js';
import { executeOpenMontageTask } from './openmontage-executor.js';
import { resolveGenericRenderEngine } from './runtime-switches.js';
import type { AgentTask } from './runtime-client.js';

export async function executeRuntimeTask(
  task: AgentTask,
  options: RuntimeExecutionOptions = {}
): Promise<RuntimeExecutionResult> {
  if (task.kind==='local_cli_agent'&&task.input.workspaceAssistant)return executeWorkspaceAssistant(task,options);
  if (task.kind === 'local_cli_agent' && task.input.referenceExtraction) return executeReferenceExtraction(task, options);
  if (task.kind === 'render' && task.input.remotionProduction && task.input.creativeSkill && task.capabilityGrantId && task.projectRevisionId) return executeCreativeSkillProduction(task,options);
  if (task.kind === 'render' && task.input.remotionProduction && task.capabilityGrantId && task.projectRevisionId) {
    const fallbackTheme = builtinFilmThemes[0]!;
    return executeCreativeSkillProduction({
      ...task,
      input: {
        ...task.input,
        _legacyTemplateFallback: true,
        creativeSkill: {
          ...motionSkillIdentity,
          reason: '已统一使用内置纯 MIT HTML Player 成片管线',
          style: { name: fallbackTheme.name, description: fallbackTheme.description },
          themeId: fallbackTheme.id,
          theme: fallbackTheme,
          mode: 'open',
          source: { repository: 'hongye007/maxsocial-skills', commit: motionSkillIdentity.commit, id: motionSkillRelease.id },
          adapter: 'maxsocial-html',
          manifestDigest: motionSkillRelease.bundleDigest
        }
      }
    }, options);
  }
  if (task.input.mixedSource && task.kind === 'render' && task.capabilityGrantId && task.projectRevisionId) return executeMixedSourceVideo(options, task.input.mixedSource as Parameters<typeof executeMixedSourceVideo>[1], task.input.materialRevision as Parameters<typeof executeMixedSourceVideo>[2]);
  if (task.kind === 'project_copilot') return executeProjectCopilot(task, options);
  if (task.input.conversationAlignment && task.capabilityGrantId && task.projectRevisionId) return executeNarrationAlignment(task, options);

  if (task.kind === 'prepared_project_check') return executePreparedProjectCheck(task, options);
  if (task.input.nativeProduction && task.projectRevisionId && task.capabilityGrantId) return executeNativeProduction(task, options);
  if (task.input.recipe) return executeGithubTrendingRecipe(task, options);

  if (task.kind === 'local_cli_agent') {
    if (task.input.skillPackage) return executeSkillPackage(task,options);
    if (task.input.runtimeSkill) return executeRuntimeSkill(task, options);
    return executeLocalCliAgentTask(task, await installedTaskSkillOptions(task,options));
  }

  if (task.kind === 'mock_media_render') {
    return executeMockTask(task);
  }

  if (task.kind === 'voiceover') {
    return executeDoubaoVoiceTask(task, options);
  }

  if (task.kind === 'render' && task.input.opinionProduction) {
    return executeOpinionProductionTask(task, options);
  }

  if (task.kind === 'render') {
    const engine = resolveGenericRenderEngine(task.input as Record<string, unknown>);
    return engine === 'html-player'
      ? executeHtmlPlayerTask(task, options)
      : executeHyperframesTask(task, options);
  }

  if (task.kind === 'media_pipeline') {
    return executeOpenMontageTask(task);
  }

  throw new Error(`Unsupported runtime task kind: ${task.kind}`);
}
