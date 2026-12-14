import { z } from 'zod';
import { publicWebsiteTarget } from './website-research.js';

export const workspaceAssistantCapability='workspace_assistant_v1';
export const workspaceAssistantToolSchema=z.discriminatedUnion('type',[
  z.object({type:z.literal('inspect_workspace')}).strict(),
  z.object({type:z.literal('install_skill'),url:z.string().url().max(500)}).strict(),
  z.object({type:z.literal('extract_reference'),sourceVersionId:z.string().min(1),instructions:z.string().max(4000).default('')}).strict(),
  z.object({type:z.literal('adopt_extraction'),extractionId:z.string().min(1)}).strict(),
  z.object({type:z.literal('refine_extraction'),extractionId:z.string().min(1),proposalDigest:z.string().regex(/^[a-f0-9]{64}$/),instructions:z.string().trim().min(1).max(4000)}).strict(),
  z.object({type:z.literal('research_website'),url:z.string().max(1000).refine(value=>Boolean(publicWebsiteTarget(value)))}).strict(),
  z.object({type:z.literal('read_skill'),skillVersionId:z.string().min(1)}).strict()
]);
export const workspaceAssistantDecisionSchema=z.object({reply:z.string().trim().min(1).max(12000),
  tool:workspaceAssistantToolSchema.optional()}).strict();
export const workspaceAssistantMessageSchema=z.object({content:z.string().trim().min(1).max(20000),
  clientMessageId:z.string().uuid(),sourceVersionIds:z.array(z.string().min(1)).max(6).default([])}).strict();
export const workspaceAssistantToolCallSchema=z.object({runId:z.string().min(1),callId:z.string().regex(/^[a-z0-9_-]{1,60}$/i),tool:workspaceAssistantToolSchema}).strict();
export type WorkspaceAssistantTool=z.infer<typeof workspaceAssistantToolSchema>;
