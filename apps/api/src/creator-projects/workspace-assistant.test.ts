import assert from 'node:assert/strict';
import type { Prisma } from '@maxsocial/db';
import { workspaceAssistantDecisionSchema, workspaceAssistantToolCallSchema } from '@maxsocial/shared';
import { requireWorkspaceConversation, runWorkspaceAssistantTool, finishWorkspaceOperation } from './workspace-assistant.js';

assert.equal(workspaceAssistantDecisionSchema.safeParse({reply:'生成样片',tool:{type:'approve_extraction',extractionId:'one'}}).success,false,'The Agent cannot grant its own sample approval.');
assert.equal(workspaceAssistantDecisionSchema.safeParse({reply:'发布',tool:{type:'publish'}}).success,false);
assert.equal(workspaceAssistantToolCallSchema.safeParse({callId:'one',tool:{type:'inspect_workspace'}}).success,false,'Calls require an active run identity.');
assert.equal(workspaceAssistantDecisionSchema.safeParse({reply:'查一下官网',tool:{type:'research_website',url:'http://127.0.0.1:1234/private'}}).success,false);

let owner='person-a',bound:string|null=null,proposalMessages=0,hidden=0,mutationCount=0;
const proposal={summary:'保留已完成的四项方案',items:[{id:'sample'}]};
const fake={
 agentConversation:{findFirst:async({where}:{where:{workspaceId:string;projectId:null;agentId:string;metadata:{equals:string}}})=>{
  assert.equal(where.workspaceId,'workspace-a');assert.equal(where.projectId,null);assert.equal(where.agentId,'workspace-assistant');
  return where.metadata.equals===owner?{id:'conversation-a'}:null;
 }},
 referenceExtraction:{findFirst:async({where}:{where:{workspaceId:string;OR:Array<{conversationId:string|null}>}})=>{
  assert.equal(where.workspaceId,'workspace-a');
  if(!where.OR.some(entry=>entry.conversationId===bound))return null;
  return {id:'extraction-a',projectId:'files-a',status:'awaiting_confirmation',proposalDigest:'a'.repeat(64),proposal,
    project:{title:'参考视频拆解',headRevision:{brief:{topic:'提取参考视频的可复用风格、模板和动效'}},stageMetadata:{}}};
 },update:async({data}:{data:{conversationId:string}})=>{bound=data.conversationId;mutationCount++;}},
 contentProject:{update:async()=>{hidden++;}},
 agentConversationMessage:{findFirst:async()=>proposalMessages?{id:'existing'}:null,create:async({data}:{data:{role:string;metadata:{referenceExtraction:{proposal:unknown;proposalDigest:string}}}})=>{
  assert.equal(data.role,'assistant');assert.deepEqual(data.metadata.referenceExtraction.proposal,proposal);assert.equal(data.metadata.referenceExtraction.proposalDigest,'a'.repeat(64));proposalMessages++;
 }}
} as unknown as Prisma.TransactionClient;
await assert.rejects(()=>requireWorkspaceConversation(fake,'workspace-a','person-b','conversation-a'),/不属于/);
assert.equal(mutationCount,0);
const adopted=await runWorkspaceAssistantTool(fake,'workspace-a','person-a','conversation-a','task-a',{type:'adopt_extraction',extractionId:'extraction-a'});
assert.equal((adopted as {adopted:boolean}).adopted,true);assert.equal(bound,'conversation-a');assert.equal(hidden,1);assert.equal(proposalMessages,1);
await runWorkspaceAssistantTool(fake,'workspace-a','person-a','conversation-a','task-a',{type:'adopt_extraction',extractionId:'extraction-a'});
assert.equal(proposalMessages,1,'Adoption must not duplicate the persisted proposal.');
bound='another-conversation';
await assert.rejects(()=>runWorkspaceAssistantTool(fake,'workspace-a','person-a','conversation-a','task-a',{type:'adopt_extraction',extractionId:'extraction-a'}),/不能使用/);
bound='conversation-a';
await assert.rejects(()=>runWorkspaceAssistantTool(fake,'workspace-a','person-a','conversation-a','task-a',{type:'refine_extraction',extractionId:'extraction-a',proposalDigest:'b'.repeat(64),instructions:'改一下'}),/已变化/);
owner='someone-else';
await assert.rejects(()=>runWorkspaceAssistantTool(fake,'workspace-a','person-a','conversation-a','task-a',{type:'read_skill',skillVersionId:'ocr-a'}),/不属于/);
// Unrelated project tasks must not inject messages or continuation into global chat.
await finishWorkspaceOperation({} as Prisma.TransactionClient,{id:'task',workspaceId:'w',conversationId:'c',input:{}},'completed',{});
console.log('PASS global assistant: owner/workspace scope, no self approval/publishing, exact existing-proposal adoption, no duplicate analysis or messages, stale edits rejected.');

// A previously removed historical attachment must not block an unrelated new turn.
const {globalInputPins}=await import('./workspace-assistant.js');
const noFiles={fileVersion:{findMany:async()=>[]}} as unknown as Prisma.TransactionClient;
assert.deepEqual(await globalInputPins(noFiles,'workspace-a','person-a',['removed'],false),[]);
await assert.rejects(()=>globalInputPins(noFiles,'workspace-a','person-a',['foreign']),/不属于/);

const {LocalRuntimeService}=await import('../local-runtime/local-runtime.service.js');
let toolsExecuted=0;
const service={
 requireRuntime:async()=>({id:'runtime-a',workspaceId:'workspace-a'}),
 requireRuntimeTask:async()=>({id:'task-a',status:'running',activeRunId:'current-run',leaseExpiresAt:new Date(Date.now()+60000),
  input:{workspaceAssistant:{actorUserId:'person-a',conversationId:'conversation-a'}}}),
 workspaceAccess:{requireRole:async()=>{throw Error('Actor permission revoked');}},
 prisma:{$transaction:async()=>{toolsExecuted++;}}
} as unknown as InstanceType<typeof LocalRuntimeService>;
await assert.rejects(()=>LocalRuntimeService.prototype.workspaceAssistantTool.call(service,'private-token','task-a',{runId:'old-run',callId:'step-1',tool:{type:'inspect_workspace'}}),/not active/);
await assert.rejects(()=>LocalRuntimeService.prototype.workspaceAssistantTool.call(service,'private-token','task-a',{runId:'current-run',callId:'step-1',tool:{type:'inspect_workspace'}}),/revoked/);
assert.equal(toolsExecuted,0,'Stale runs and revoked actors cannot reach scoped tools.');
