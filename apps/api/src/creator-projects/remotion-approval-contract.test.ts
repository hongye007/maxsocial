import assert from 'node:assert/strict';
import { remotionTemplates } from '@maxsocial/shared';
import { remotionApprovalSchema as schema } from './remotion-approval-contract.js';
import { finishRemotionVisualRevision } from './remotion-production.js';
const template = Object.values(remotionTemplates)[0];
const approval = { draftTaskId: 'draft-a', revisionId: 'revision-a', narrationConfirmed: true, styleConfirmed: true };
assert(schema.safeParse(approval).success);
assert(schema.safeParse({ ...approval, targetTemplate: { id: template.id, version: template.version } }).success,
  'First approval may explicitly lock the selected template without reusing an old voice');
assert(!schema.safeParse({ ...approval, narrationConfirmed: false }).success);
assert(!schema.safeParse({ ...approval, targetTemplate: { id: template.id } }).success);
const shotRevision = { source: 'https://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000000', shots: [] };
assert(schema.safeParse({ ...approval, reuseVoiceFromTaskId: 'render-a', shotRevision }).success);
assert(!schema.safeParse({ ...approval, shotRevision }).success,
  'A shot override must not skip the approved-production requirement');
console.log('Remotion approval permits initial template selection while retaining confirmation and reuse guards');
const projectPin={versionId:'new-image',filename:'page.png',contentType:'image/png',byteSize:5,sha256:'a'.repeat(64)};
await assert.rejects(finishRemotionVisualRevision({
  agentTask:{findFirst:async()=>({id:'source',input:{remotionDraftTaskId:'old-draft',projectMediaPins:[]}})},
  agentConversationMessage:{findFirst:async()=>({content:'Inspect the new images before production'})},
  workspaceMember:{findFirst:async()=>({role:'operator'})},
  contentProject:{findFirst:async()=>({headRevisionId:'revision'})}
} as never,{id:'copilot',workspaceId:'workspace',projectId:'project',conversationId:'conversation',
  input:{baseRevisionId:'revision',messageId:'message',projectVideoResearch:{actorUserId:'user'},projectMediaPins:[projectPin]}},
  {displayText:'Retry visuals',model:'test',visualRevision:{sourceTaskId:'source'}}),/新增项目素材/);
console.log('New private image versions cannot bypass draft confirmation through a visual revision');
