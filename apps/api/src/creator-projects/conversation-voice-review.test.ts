import assert from 'node:assert/strict';
import { conversationVoiceReviews } from './conversation-voice-review.js';

const preview = (id:string, versionId:string, replyToMessageId:string, extra:Record<string,unknown>={}) => ({
  id, role:'assistant', metadata:{ voicePreview:{ versionId, sampleVersionId:'sample-1' }, replyToMessageId, ...extra }
});
const request = (id:string) => ({id, role:'user', metadata:{automated:true}});
const feedback = (id:string, versionId:string) => ({id, role:'user', metadata:{voiceReview:{versionId}}});

{
  const states = conversationVoiceReviews([preview('a','v1','r1'), request('r1')], 'sample-1');
  assert.equal(states.get('a'), 'pending');
}
{
  const states = conversationVoiceReviews([
    feedback('feedback', 'v1'), preview('a','v1','r1'), request('r1')
  ], 'sample-1');
  assert.equal(states.get('a'), 'changes_requested');
}
{
  const states = conversationVoiceReviews([
    {id:'question', role:'user', metadata:{}}, preview('a','v1','r1'), request('r1')
  ], 'sample-1');
  assert.equal(states.get('a'), 'pending');
}
{
  const states = conversationVoiceReviews([
    preview('b','v2','r2'), request('r2'), preview('a','v1','r1'), request('r1')
  ], 'sample-1');
  assert.equal(states.get('b'), 'pending');
  assert.equal(states.get('a'), 'superseded');
}
{
  const approved = preview('a','v1','r1',{voiceReview:{decision:'approved'}});
  assert.equal(conversationVoiceReviews([approved,request('r1')],'sample-1').get('a'),'approved');
  assert.equal(conversationVoiceReviews([feedback('feedback','v1'),approved,request('r1')],'sample-1').get('a'),'changes_requested');
  assert.equal(conversationVoiceReviews([feedback('other-feedback','v2'),approved,request('r1')],'sample-1').get('a'),'approved');
  assert.equal(conversationVoiceReviews([approved,request('r1')],'sample-2').get('a'),'superseded');
}
{
  const states = conversationVoiceReviews([
    preview('a','v1','r1'), feedback('feedback-during-generation','v1'), request('r1')
  ],'sample-1');
  assert.equal(states.get('a'),'changes_requested','feedback while TTS is running must invalidate its late result');
}
console.log('PASS conversation voice review states, feedback invalidation and late generation');
