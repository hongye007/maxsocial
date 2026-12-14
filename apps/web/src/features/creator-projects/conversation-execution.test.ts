import assert from 'node:assert/strict';
import { conversationExecutionAction, isContinuationRequest, isConversationPlanConfirmed } from './conversation-execution';

for (const text of ['继续', '可以了，继续推进吧', '继续执行。', '直接开始', '按计划继续', 'go ahead', 'Continue!']) {
  assert.equal(isContinuationRequest(text), true, text);
}
for (const text of ['继续吗？', '不要继续', '继续之前先说一下费用', '可以了', '如果继续会怎样', '请问继续的步骤是什么']) {
  assert.equal(isContinuationRequest(text), false, text);
}
const plan = { title: '完整配音与精剪', summary: '', steps: [] };
const full = { importKind: 'narration_full', reviewStatus: 'pending' };
assert.equal(conversationExecutionAction(plan, []), 'narration');
assert.equal(conversationExecutionAction(plan, [{ importKind: 'narration_preview', reviewStatus: 'approved' }]), 'narration');
assert.equal(conversationExecutionAction(plan, [full]), 'review_narration');
assert.equal(conversationExecutionAction(plan, [{ ...full, reviewStatus: 'approved' }]), 'align_video');
assert.equal(conversationExecutionAction(plan, [{ ...full, reviewStatus: 'superseded' }], true), 'review_video');
assert.equal(conversationExecutionAction(plan, [], true, true), 'prepare_release');
assert.equal(conversationExecutionAction(plan, [], true, true, true), 'review_release');
assert.equal(conversationExecutionAction(plan, [], true, false, true), 'review_video');
assert.equal(conversationExecutionAction(plan, [{ ...full, reviewStatus: 'changes_requested' }]), 'narration');
assert.equal(conversationExecutionAction(plan, [{ ...full, reviewStatus: 'superseded' }, full]), 'review_narration');
assert.equal(conversationExecutionAction({ title: '整理素材', summary: '', steps: [] }, []), 'production');
// A video deliverable creates its narration inside production; a narration mention in the steps must not add a separate voice step.
const videoPlan = { title: '产品演示短片', summary: '用定制样式制作 30 秒短片，口播和字幕随成片一起生成。',
  steps: [{ title: '确认画面节奏', details: '配音在制作阶段自动生成并写入字幕时间轴。' }],
  deliverables: ['30 秒竖屏成片（含配音与字幕）'] };
assert.equal(conversationExecutionAction(videoPlan, []), 'production', 'A video deliverable generates narration inside production');
const narratedDraftPlan = { title: '工具测评', summary: '做出能直接发布的成片', steps: [{ title: '写口播稿', details: '按节奏收口' }], deliverables: ['成片视频'] };
assert.equal(conversationExecutionAction(narratedDraftPlan, [], false, false, false, true), 'production', 'An attached video draft owns narration');
assert.equal(conversationExecutionAction({ title: '播客音频', summary: '把定稿录成音频', steps: [],
  deliverables: ['完整配音音频（mp3）'] }, []), 'narration', 'An audio-only deliverable still requests narration');
assert.equal(conversationExecutionAction({ title: '整理素材', summary: '', steps: [] }, [], false, false, false, true), 'production');
assert.equal(isConversationPlanConfirmed(true, { applied: false }), false, 'A new proposal requires confirmation even if an older brief was confirmed');
assert.equal(isConversationPlanConfirmed(false, { applied: true }), false);
assert.equal(isConversationPlanConfirmed(true, { applied: true }), true);
assert.equal(isConversationPlanConfirmed(true), true);
console.log('PASS continuation intent and next action without duplicate narration');
