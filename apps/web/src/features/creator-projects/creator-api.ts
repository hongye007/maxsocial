import type {CreatorFile} from './creator-files-panel';
import type { CreatorIntake, GraphicPost } from '@maxsocial/shared';
import { apiRequest, getApiBaseUrl, getStoredAuthToken } from '../../lib/api/client';
export type Brief = CreatorIntake['briefDraft'];
export type RevisionCreativeSkill = {
  id?: string;
  skillVersionId?: string;
  mode?: 'constrained' | 'open';
  themeId?: string;
  reason?: string;
  style?: { name?: string; description?: string; referenceAssetId?: string };
  theme?: {
    id?: string;
    name?: string;
    description?: string;
    pace?: { holdSeconds?: number; enterSeconds?: number };
    color?: { ground?: string; paper?: string; ink?: string; accent?: string; muted?: string; line?: string };
  };
};
export type RevisionSkillSelection = {
  skillVersionId?: string;
  templateVersionId?: string;
  templateId?: string;
  recipeId?: string;
  recipeVersion?: string;
  templateVersion?: string;
  creativeSkill?: RevisionCreativeSkill | null;
  graphic?: GraphicPost | null;
};
export type Revision = {
  id: string;
  ordinal: number;
  brief: Brief;
  sourceIds: string[];
  contentDigest: string;
  productionDigest: string;
  skillSelection?: RevisionSkillSelection | null;
  confirmedAt: string | null;
  createdAt?: string;
  reason?: string | null;
};
export type BriefImpact = {previousRevisionId:string;currentRevisionId:string;changedFields:string[];changes:{field:string;before:unknown;after:unknown}[];sourcesChanged:boolean;recipeChanged:boolean;reviewNarration:boolean;reviewMaterials:boolean};
export type CreatorContext = {referenceExtraction?:{id:string;status:string}|null;nativeBriefImpact?: (BriefImpact & {taskId:string})|null;files:CreatorFile[];productionMaterials?:Array<{id:string;filename:string;ordinal:number;shared:boolean;byteSize:number;githubSourceUrl?:string;githubCaptureName?:string}>;preparations:Array<{id:string;runtimeId:string;checkedAt:string;displayName:string}>;tasks:Array<{id:string;kind:string;status:string;inputDigest:string;projectRevisionId:string|null;preparationTaskId?:string|null;rootTaskId:string|null;retryOfTaskId:string|null;runs:Array<{id:string;status:string}>;events:Array<{id:string;level:string;message:string}>}>;phase:string;viewDigest:string;project:{id:string;workspaceId:string;title:string;generation:number;headRevisionId:string;confirmedRevisionId:string|null;stageMetadata?:{narrationVoice?:{id?:string;name?:string}|null}|null;headRevision:Revision;revisions:Revision[];sourceSnapshots:Array<{id:string;inspirationItemId?:string|null;snapshot:{title:string;url:string|null;capturedAt:string;content:string;githubRank?:number};snapshotDigest:string}>}};
export const creatorBase=(w:string,p:string)=>`/workspaces/${w}/content-projects/${p}`;
export const creatorContext=(w:string,p:string)=>apiRequest<CreatorContext>(creatorBase(w,p)+'/context');
export const creatorCommand=<T,>(path:string,body:unknown,key:string,timeoutMs?:number)=>apiRequest<T>(path,{method:'POST',body,timeoutMs,headers:{'Idempotency-Key':key}});

export async function fetchProjectFile(workspaceId: string, file: { fileId: string; versionId: string; referenceId: string }, signal?: AbortSignal) {
  const path = `/workspaces/${workspaceId}/files/${file.fileId}/versions/${file.versionId}/content?scopeReferenceId=${file.referenceId}`;
  const timeout = AbortSignal.timeout(60000);
  const response = await fetch(getApiBaseUrl() + path, {
    headers: { Authorization: 'Bearer ' + getStoredAuthToken() },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error('Unable to read this project file');
  return response.blob();
}
