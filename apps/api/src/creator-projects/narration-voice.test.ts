import assert from 'node:assert/strict';
import { auditionFailureMessage, pickClearVoices, retainedVoiceFromAudit, selectDraftVoice } from './narration-voice.js';
import { parseElevenLabsVoicePage } from '../system-settings/elevenlabs-voice.js';

const voice=(id:string,gender:string,languages=['zh'],description='Clear confident professional narration')=>
  ({id,name:id,labels:{gender},languages,description});
const candidates=pickClearVoices([voice('current','female'),voice('soft','female',['zh'],'Soft breathy whisper'),
  voice('english','male',['en']),voice('clear-male','male'),voice('clear-female','female')],'current');
assert.deepEqual(candidates.map(item=>item.id),['clear-male','clear-female']);
assert.deepEqual(pickClearVoices([voice('english','male',['en']),voice('soft','female',['zh'],'Soft whisper')]),[]);
assert.equal(pickClearVoices([voice('software-narrator','male',['zh'],'Clear confident software narration')]).length,1);
assert.match(auditionFailureMessage('catalog',new DOMException('timed out','AbortError')),/尚未合成试听/);
assert.match(auditionFailureMessage('speech',new DOMException('timed out','AbortError')),/先检查结果/);
assert.match(auditionFailureMessage('catalog',Error('elevenlabs_missing_permissions')),/权限/);
assert.deepEqual(retainedVoiceFromAudit('prior-task',{provider:'elevenlabs',voiceId:'prior-voice',voiceName:'Prior Chinese'}),
  {id:'prior-voice',name:'Prior Chinese',sourceTaskId:'prior-task'});
assert.throws(()=>retainedVoiceFromAudit('prior-task',{provider:'other',voiceId:'prior-voice',voiceName:'Prior'}),/原制作音色/);
assert.throws(()=>retainedVoiceFromAudit('prior-task',{provider:'elevenlabs',voiceId:'invalid/path',voiceName:'Prior'}),/原制作音色/);
const providerPage=parseElevenLabsVoicePage({voices:[{voice_id:'valid',name:'n'.repeat(200),labels:{nested:{unexpected:true}},verified_languages:[{unexpected:'field'}]},
  {voice_id:'invalid/id',name:'skip invalid identity'}]});
assert.equal(providerPage.voices.length,1);
assert.equal(providerPage.voices[0].name.length,160);
assert.equal(providerPage.voices[0].labels,undefined);
assert.equal(providerPage.voices[0].verified_languages,undefined);
const creator={command:async(_u:string,_w:string,_scope:string,_key:string,_input:unknown,run:(tx:unknown)=>Promise<unknown>)=>run({
  contentProject:{updateMany:async()=>({count:1}),findFirst:async()=>({headRevisionId:'new-revision',stageMetadata:{draftVoiceAuditions:{revisionId:'old-revision',choices:[{versionId:'old'}]}}})}
})};
await assert.rejects(selectDraftVoice(creator as never,'user','workspace','project','old','key'),/当前口播/);
await assert.rejects(selectDraftVoice(creator as never,'user','workspace','project','foreign','key'),/当前口播/);
console.log('Narration voice selection favors clear Chinese voices and rejects stale/unknown auditions');
