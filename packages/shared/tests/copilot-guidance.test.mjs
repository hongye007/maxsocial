import assert from 'node:assert/strict';
import { copilotGuidanceSchema, copilotResultSchema, createAgentTextAttachmentInputSchema } from '../dist/index.js';

const clarification = copilotGuidanceSchema.parse({
  phase: 'clarifying',
  clarifications: [{ id: 'audience', statement: '主要受众是独立内容创作者。', why: '受众会改变案例和表达方式。' }]
});
assert.equal(clarification.clarifications.length, 1);
assert.equal(copilotGuidanceSchema.safeParse({ phase: 'clarifying', clarifications: [] }).success, false);
assert.equal(copilotGuidanceSchema.safeParse({ phase: 'plan_ready', clarifications: [] }).success, false);

const result = copilotResultSchema.parse({
  displayText: '事实已经足够，可以确认计划。',
  model: 'local-model',
  changes: { audience: '独立内容创作者' },
  guidance: {
    phase: 'plan_ready',
    clarifications: [],
    plan: {
      title: '内容工作流闭环',
      summary: '先澄清观点，再完成脚本、制作和审阅。',
      steps: [{ title: '锁定脚本', details: '根据确认事实形成脚本。', checkpoint: '用户确认脚本' }],
      deliverables: ['脚本'],
      assumptions: ['使用现有来源']
    }
  }
});
assert.equal(result.guidance?.phase, 'plan_ready');

assert.equal(createAgentTextAttachmentInputSchema.safeParse({filename:'notes.txt',contentType:'text/plain',content:'facts'}).success,true);
assert.equal(createAgentTextAttachmentInputSchema.safeParse({filename:'frame.png',contentType:'image/png',contentBase64:'aW1hZ2U='}).success,true);
assert.equal(createAgentTextAttachmentInputSchema.safeParse({filename:'invalid',content:'facts',contentBase64:'ZmFjdHM='}).success,false);
assert.equal(createAgentTextAttachmentInputSchema.safeParse({filename:'invalid',contentBase64:'not base64'}).success,false);

console.log('PASS copilot clarification and plan guidance');
